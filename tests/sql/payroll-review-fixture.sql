-- Used only in the disposable payroll review database.
begin;
do $$
begin
  if current_database() <> 'sbuild_payroll_review_test' then
    raise exception 'Run this fixture in the disposable payroll review database';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end;
$$;
insert into public.sbuild_projects values
  ('00000000-0000-4000-8000-000000007101'),
  ('00000000-0000-4000-8000-000000007102');
insert into public.sbuild_profiles values
  ('00000000-0000-4000-8000-000000007201', 'Director', 'owner', true),
  ('00000000-0000-4000-8000-000000007202', 'Accountant', 'worker', true),
  ('00000000-0000-4000-8000-000000007203', 'Approver', 'foreman', true),
  ('00000000-0000-4000-8000-000000007204', 'Worker', 'worker', true),
  ('00000000-0000-4000-8000-000000007205', 'Inactive member', 'worker', false);
insert into public.sbuild_project_members (project_id, user_id)
select '00000000-0000-4000-8000-000000007101', user_id from public.sbuild_profiles;
insert into public.sbuild_work_reports (id, project_id, worker_id, status, work_date, quantity, worker_rate)
values ('00000000-0000-4000-8000-000000007301','00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007204','owner_approved','2025-06-11',4,75);
commit;
