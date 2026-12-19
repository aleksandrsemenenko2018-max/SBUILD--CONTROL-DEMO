-- Stage after the idempotent report submission and the report approval guards.
begin;

create table public.sbuild_work_report_supplements (
  report_id uuid primary key references public.sbuild_work_reports(id),
  source_report_id uuid not null references public.sbuild_work_reports(id),
  check (report_id <> source_report_id)
);
alter table public.sbuild_work_report_supplements enable row level security;
revoke all on public.sbuild_work_report_supplements from public, anon, authenticated, service_role;
grant select on public.sbuild_work_report_supplements to authenticated;
create policy read_visible_work_report_supplements on public.sbuild_work_report_supplements
for select to authenticated using (
  exists (select 1 from public.sbuild_work_reports r where r.id = report_id
    and sbuild_private.can_access_project(r.project_id)
    and (r.worker_id = (select auth.uid()) or sbuild_private.can_manage_project(r.project_id)))
  and exists (select 1 from public.sbuild_work_reports r where r.id = source_report_id)
);

create function sbuild_private.link_work_report_supplement(p_report uuid, p_source uuid, p_operation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not exists (
    select 1 from public.sbuild_work_reports new_report
    join public.sbuild_work_reports source
      on source.id = p_source and source.project_id = new_report.project_id
      and source.worker_id = new_report.worker_id and source.work_date = new_report.work_date
      and source.zone_id is not distinct from new_report.zone_id
    where new_report.id = p_report and new_report.worker_id = (select auth.uid())
      and new_report.submission_id = p_operation and new_report.submission_position = 1
      and sbuild_private.can_access_project(source.project_id) is true
      and new_report.id <> source.id and (new_report.created_at, new_report.id) > (source.created_at, source.id)
  ) then
    raise insufficient_privilege using message = 'Only the author can link work for the same project, zone and date';
  end if;
  insert into public.sbuild_work_report_supplements(report_id, source_report_id)
  values (p_report,p_source) on conflict (report_id) do nothing;
  if not exists (
    select 1 from public.sbuild_work_report_supplements where report_id = p_report and source_report_id = p_source
  ) then raise invalid_parameter_value using message = 'This supplemental report already refers to another source'; end if;
end;
$$;

create function public.sbuild_submit_work_report_supplement(
  p_source_report_id uuid, p_operation_id uuid, p_description text, p_unit text, p_quantity numeric
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  source record;
  saved uuid;
begin
  select project_id, zone_id, work_date into source from public.sbuild_work_reports where id = p_source_report_id and worker_id = (select auth.uid());
  if not found or sbuild_private.can_access_project(source.project_id) is distinct from true then
    raise insufficient_privilege using message = 'The source report is not available to its author';
  end if;
  saved := (public.sbuild_submit_work_reports_once(
    source.project_id, p_operation_id, source.zone_id, source.work_date,
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'description', p_description, 'unit', p_unit, 'quantity', p_quantity))
  ))[1];
  perform sbuild_private.link_work_report_supplement(saved, p_source_report_id, p_operation_id);
  return saved;
end;
$$;

revoke execute on function sbuild_private.link_work_report_supplement(uuid,uuid,uuid),
 public.sbuild_submit_work_report_supplement(uuid,uuid,text,text,numeric) from public, anon, service_role;
grant execute on function sbuild_private.link_work_report_supplement(uuid,uuid,uuid),
 public.sbuild_submit_work_report_supplement(uuid,uuid,text,text,numeric) to authenticated;
notify pgrst, 'reload schema';
commit;
