-- Run after work-assignments-fixture.sql in a fresh disposable PostgreSQL database.
alter table public.sbuild_work_reports add column if not exists foreman_approved_by uuid;
alter table public.sbuild_work_reports add column if not exists owner_approved_by uuid;
alter table public.sbuild_work_reports add column fixture_gate_open boolean not null default true;
alter table public.sbuild_work_reports enable row level security;
-- Give managers a fixture DELETE path so the approval guard itself must stop deletion.
grant select,insert,update,delete on public.sbuild_work_reports to authenticated;
create policy fixture_report_read on public.sbuild_work_reports for select to authenticated
  using (sbuild_private.can_access_project(project_id));
create policy fixture_report_write on public.sbuild_work_reports for update to authenticated
  using (sbuild_private.can_manage_project(project_id))
  with check (sbuild_private.can_manage_project(project_id));
create policy fixture_report_delete on public.sbuild_work_reports for delete to authenticated
  using (sbuild_private.can_manage_project(project_id));
create policy fixture_report_insert on public.sbuild_work_reports for insert to authenticated
  with check (sbuild_private.can_access_project(project_id));

-- Stand-in for any installed evidence gate. Its failure must roll back the audit write too.
create function sbuild_private.fixture_gate() returns trigger language plpgsql as $$
begin
  if new.status = 'owner_approved' and not new.fixture_gate_open then
    raise check_violation using message = 'Existing report evidence gate denied approval';
  end if;
  return new;
end
$$;
create trigger zz_fixture_existing_evidence_gate before update on public.sbuild_work_reports
for each row execute function sbuild_private.fixture_gate();
