-- Create a draft only, from an exact already approved source row.
begin;
create table sbuild_private.estimate_import_work_drafts (
 project_id uuid not null,
 import_id uuid not null,
 version integer not null,
 row_number integer not null check(row_number between 1 and 1000),
 zone_id uuid not null references public.sbuild_zones(id),
 estimate_item_id uuid not null unique references public.sbuild_estimate_items(id),
 created_by uuid not null references public.sbuild_profiles(user_id),
 created_at timestamptz not null default clock_timestamp(),
 primary key(project_id,import_id,version,row_number),
 foreign key(project_id,import_id,version)
  references public.sbuild_estimate_import_version_approvals(project_id,import_id,version)
);
alter table sbuild_private.estimate_import_work_drafts enable row level security;
revoke all on sbuild_private.estimate_import_work_drafts from public,anon,authenticated,service_role;

create function public.sbuild_draft_approved_import_work(p_project_id uuid,p_import_id uuid,
 p_version integer,p_row_number integer,p_zone_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 latest integer;
 source jsonb;
 archived sbuild_private.estimate_import_work_drafts%rowtype;
 item_id uuid;
begin
 perform sbuild_private.require_estimate_import_owner(p_project_id);
 if p_row_number is null or p_row_number not between 1 and 1000 or p_zone_id is null then
   raise invalid_parameter_value using message='Select a saved work row and a project zone';
 end if;
 select d.latest_version into latest from sbuild_private.estimate_imports d
 where (d.project_id,d.import_id)=(p_project_id,p_import_id) for update;
 if not found then raise invalid_parameter_value using message='Unknown estimate'; end if;
 select * into archived from sbuild_private.estimate_import_work_drafts d
 where (d.project_id,d.import_id,d.version,d.row_number)=(p_project_id,p_import_id,p_version,p_row_number);
 if found then
   if archived.zone_id is distinct from p_zone_id then
     raise check_violation using message='This source row already has a draft in another zone';
   end if;
   return archived.estimate_item_id;
 end if;
 if latest is distinct from p_version then raise serialization_failure using message='Open the latest version'; end if;
 if not exists(select 1 from public.sbuild_estimate_import_version_approvals a
   where (a.project_id,a.import_id,a.version)=(p_project_id,p_import_id,p_version)) then
   raise check_violation using message='Approve the exact estimate import version first';
 end if;
 if exists(select 1 from sbuild_private.estimate_version_approvals a
   where (a.project_id,a.import_id,a.version)=(p_project_id,p_import_id,p_version)) then
   raise check_violation using message='This version already has an approved mapping';
 end if;
 perform 1 from public.sbuild_zones z where z.id=p_zone_id and z.project_id=p_project_id for share;
 if not found then raise insufficient_privilege; end if;
 select v.rows -> (p_row_number-1) into source from sbuild_private.estimate_import_versions v
 where (v.project_id,v.import_id,v.version)=(p_project_id,p_import_id,p_version);
 if source->>'kind' is distinct from 'work' or nullif(btrim(source->>'label'),'') is null or
    nullif(source->>'unit','') is null or coalesce((source->>'quantity')::numeric,0)<=0 then
   raise check_violation using message='Only positive saved work rows can become drafts';
 end if;
 item_id := gen_random_uuid();
 insert into public.sbuild_estimate_items(id,project_id,zone_id,description,unit,quantity,status)
 values(item_id,p_project_id,p_zone_id,source->>'label',source->>'unit',(source->>'quantity')::numeric,'draft');
 insert into sbuild_private.estimate_import_work_drafts
 (project_id,import_id,version,row_number,zone_id,estimate_item_id,created_by)
 values(p_project_id,p_import_id,p_version,p_row_number,p_zone_id,item_id,actor);
 return item_id;
end;
$$;
revoke all on function public.sbuild_draft_approved_import_work(uuid,uuid,integer,integer,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_draft_approved_import_work(uuid,uuid,integer,integer,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
