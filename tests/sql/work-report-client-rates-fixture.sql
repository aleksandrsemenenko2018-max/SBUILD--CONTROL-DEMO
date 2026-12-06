-- Run after work-assignments-fixture.sql and client-report-snapshot-fixture.sql.
alter table public.sbuild_work_reports enable row level security;
grant select on public.sbuild_work_reports to authenticated;
create policy fixture_scoped_report_reads on public.sbuild_work_reports for select to authenticated using (
  sbuild_private.can_manage_project(project_id)
  or (worker_id = (select auth.uid()) and sbuild_private.can_access_project(project_id))
);
insert into public.sbuild_project_members values
  ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912');
insert into public.sbuild_profiles values
  ('00000000-0000-4000-8000-000000000914','Foreman','foreman',true),
  ('00000000-0000-4000-8000-000000000915','Accountant','accountant',true);
insert into public.sbuild_project_members values
  ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000914'),
  ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000915');
