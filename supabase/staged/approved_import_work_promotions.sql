-- Promote a catalogued import draft into the plan, with no costs or payments.
begin;
create table sbuild_private.estimate_import_work_promotions (
 estimate_item_id uuid primary key references sbuild_private.estimate_import_work_drafts(estimate_item_id),
 catalogue_id uuid not null references public.sbuild_work_catalog(id),
 approved_by uuid not null references public.sbuild_profiles(user_id),
 reason text not null check(char_length(reason) between 1 and 500),
 approved_at timestamptz not null default clock_timestamp()
);
alter table sbuild_private.estimate_import_work_promotions enable row level security;
revoke all on sbuild_private.estimate_import_work_promotions from public,anon,authenticated,service_role;

create function public.sbuild_read_import_work_draft(p_project_id uuid,p_import_id uuid,p_version integer,p_row_number integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 found_item public.sbuild_estimate_items%rowtype;
 result jsonb;
begin
 perform sbuild_private.require_estimate_import_owner(p_project_id);
 select i.* into found_item from sbuild_private.estimate_import_work_drafts d join public.sbuild_estimate_items i
 on i.id=d.estimate_item_id and i.project_id=d.project_id
 where (d.project_id,d.import_id,d.version,d.row_number)=(p_project_id,p_import_id,p_version,p_row_number);
 if not found then return null; end if;
 return jsonb_build_object('id',found_item.id,'status',found_item.status,
  'candidates',case when found_item.status='draft' then coalesce((
    select jsonb_agg(to_jsonb(candidate) order by candidate.title,candidate.id) from (
      select c.id,c.title from public.sbuild_work_catalog c where c.unit=found_item.unit and c.approved_at is not null and c.approved_by is not null order by title,id limit 200
    ) candidate
  ),'[]'::jsonb) else '[]'::jsonb end);
end $$;

create function public.sbuild_promote_import_work_draft(p_project_id uuid,p_import_id uuid,p_version integer,
 p_row_number integer,p_catalogue_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 work public.sbuild_estimate_items%rowtype;
 saved sbuild_private.estimate_import_work_promotions%rowtype;
 current_version integer;
 source_row jsonb;
 note text := btrim(p_reason,E' \n\r\t');
begin
 perform sbuild_private.require_estimate_import_owner(p_project_id);
 select d.latest_version into current_version from sbuild_private.estimate_imports d
 where (d.project_id,d.import_id)=(p_project_id,p_import_id) for update;
 if not found then raise invalid_parameter_value; end if;
 select i.* into work from sbuild_private.estimate_import_work_drafts d join public.sbuild_estimate_items i
 on i.id=d.estimate_item_id and i.project_id=d.project_id and i.zone_id=d.zone_id
 where (d.project_id,d.import_id,d.version,d.row_number)=(p_project_id,p_import_id,p_version,p_row_number) for update of i;
 if not found then raise insufficient_privilege; end if;
 select * into saved from sbuild_private.estimate_import_work_promotions p where p.estimate_item_id=work.id;
 if found then
   if (saved.catalogue_id,saved.reason) is distinct from (p_catalogue_id,note) then raise unique_violation; end if;
   if work.status is distinct from 'approved' or work.catalog_id is distinct from saved.catalogue_id then
     raise check_violation using message='The approved item is no longer aligned with its confirmation';
   end if;
   return work.id;
 end if;
 if current_version is distinct from p_version then raise serialization_failure; end if;
 if exists(select 1 from sbuild_private.estimate_version_approvals a
   where (a.project_id,a.import_id,a.version)=(p_project_id,p_import_id,p_version)) then
   raise check_violation using message='This import version was already mapped';
 end if;
 if work.status is distinct from 'draft' or work.worker_rate is not null or work.client_rate is not null then raise check_violation; end if;
 select v.rows -> (p_row_number-1) into source_row from sbuild_private.estimate_import_versions v
 where (v.project_id,v.import_id,v.version)=(p_project_id,p_import_id,p_version);
 if source_row->>'kind' is distinct from 'work' or
    (source_row->>'label',source_row->>'unit',(source_row->>'quantity')::numeric)
    is distinct from (work.description,work.unit,work.quantity) then
   raise check_violation using message='The draft differs from the approved import row';
 end if;
 perform 1 from public.sbuild_work_catalog c where c.id=p_catalogue_id and c.unit=work.unit and c.approved_at is not null and c.approved_by is not null for share;
 if not found then raise check_violation using message='Select a catalogue item in the exact same unit'; end if;
 insert into sbuild_private.estimate_import_work_promotions(estimate_item_id,catalogue_id,approved_by,reason)
 values(work.id,p_catalogue_id,auth.uid(),note);
 update public.sbuild_estimate_items set catalog_id=p_catalogue_id,status='approved' where id=work.id and project_id=p_project_id;
 return work.id;
end $$;
revoke all on function public.sbuild_read_import_work_draft(uuid,uuid,integer,integer),
 public.sbuild_promote_import_work_draft(uuid,uuid,integer,integer,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_read_import_work_draft(uuid,uuid,integer,integer),
 public.sbuild_promote_import_work_draft(uuid,uuid,integer,integer,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
