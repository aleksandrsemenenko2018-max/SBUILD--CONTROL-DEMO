
BEGIN;
create table sbuild_private.checklist_suggestion_sources (
 source_id text not null, source_version integer not null check (source_version > 0),
 specialty text not null, work_system text not null, enabled boolean not null default false,
 primary key (source_id,source_version,specialty,work_system)
);
create table sbuild_private.checklist_suggestion_operations (
 actor uuid not null, operation_id uuid not null, request jsonb not null, checklist_id uuid,
 primary key(actor,operation_id)
);
alter table sbuild_private.checklist_suggestion_sources enable row level security;
alter table sbuild_private.checklist_suggestion_operations enable row level security;
revoke all on sbuild_private.checklist_suggestion_sources,sbuild_private.checklist_suggestion_operations from public,anon,authenticated;
create function sbuild_private.save_checklist_suggestion_draft(
 p_project_id uuid,p_zone_id uuid,p_specialty text,p_system text,p_source_id text,p_source_version integer,
 p_title text,p_items jsonb,p_preview_revision integer,p_operation_id uuid,p_confirmed boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 a uuid := auth.uid(); v_request jsonb; v_old jsonb; v_items jsonb; v_id uuid;
begin
 if a is null or sbuild_private.can_manage_project(p_project_id) is distinct from true then
   raise insufficient_privilege;
 end if;
 if p_confirmed is distinct from true or p_operation_id is null or coalesce(p_preview_revision,0)<1
   or coalesce(p_source_version,0)<1 or nullif(btrim(p_title),'') is null or length(p_title)>150
   or not exists(select 1 from public.sbuild_zones z where z.id=p_zone_id and z.project_id=p_project_id)
   or jsonb_typeof(p_items) is distinct from 'array' then raise check_violation; end if;
 if jsonb_array_length(p_items) not between 1 and 30 then raise check_violation; end if;
 if exists(select 1 from jsonb_array_elements(p_items) x(value) where jsonb_typeof(x.value) <> 'string'
   or nullif(btrim(x.value #>> '{}'),'') is null or length(x.value #>> '{}')>240
   or (x.value #>> '{}') ~ '[[:cntrl:]]') then raise check_violation; end if;
 perform 1 from sbuild_private.checklist_suggestion_sources s where s.source_id=p_source_id
   and s.source_version=p_source_version and s.specialty=p_specialty and s.work_system=p_system and s.enabled for share;
 if not found then raise check_violation using message='Unknown checklist source for selected system'; end if;
 v_request:=jsonb_build_array(p_project_id,p_zone_id,p_specialty,p_system,p_source_id,p_source_version,p_title,p_items,p_preview_revision);
 insert into sbuild_private.checklist_suggestion_operations(actor,operation_id,request)
 values(a,p_operation_id,v_request) on conflict (actor,operation_id) do nothing;
 select o.request,o.checklist_id into strict v_old,v_id from sbuild_private.checklist_suggestion_operations o
 where o.actor=a and o.operation_id=p_operation_id for update;
 if v_old is distinct from v_request then raise check_violation using message='Operation payload differs'; end if;
 if v_id is not null then return v_id; end if;
 select jsonb_agg(jsonb_build_object('text',x.value #>> '{}','done',false) order by x.n) into v_items
 from jsonb_array_elements(p_items) with ordinality x(value,n);
 insert into public.sbuild_quality_checklists(project_id,zone_id,report_id,specialty,title,items,status,created_by)
 values(p_project_id,p_zone_id,null,p_specialty,p_title,v_items,'draft',a) returning id into v_id;
 update sbuild_private.checklist_suggestion_operations set checklist_id=v_id where actor=a and operation_id=p_operation_id;
 return v_id;
end $$;
revoke all on function sbuild_private.save_checklist_suggestion_draft(uuid,uuid,text,text,text,integer,text,jsonb,integer,uuid,boolean) from public,anon,authenticated;
grant execute on function sbuild_private.save_checklist_suggestion_draft(uuid,uuid,text,text,text,integer,text,jsonb,integer,uuid,boolean) to authenticated;
create function public.sbuild_save_checklist_suggestion_draft(
 p_project_id uuid,p_zone_id uuid,p_specialty text,p_system text,p_source_id text,p_source_version integer,
 p_title text,p_items jsonb,p_preview_revision integer,p_operation_id uuid,p_confirmed boolean
) returns uuid language sql security invoker set search_path = '' as $$
 select sbuild_private.save_checklist_suggestion_draft($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
$$;
revoke all on function public.sbuild_save_checklist_suggestion_draft(uuid,uuid,text,text,text,integer,text,jsonb,integer,uuid,boolean) from public,anon,authenticated;
grant execute on function public.sbuild_save_checklist_suggestion_draft(uuid,uuid,text,text,text,integer,text,jsonb,integer,uuid,boolean) to authenticated;
commit;

