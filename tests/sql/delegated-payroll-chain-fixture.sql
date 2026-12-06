-- Extend only the disposable clone of the staged work-assignment fixture.
begin;
do $$ begin
  if current_database() <> 'sbuild_delegated_payroll_chain_test'
    or to_regprocedure('sbuild_private.require_during_work_photo()') is null
    or to_regclass('sbuild_private.payroll_reviews') is not null then
    raise exception 'Use the disposable staged-workflow clone';
  end if;
end $$;
alter table public.sbuild_work_reports add column foreman_approved_by uuid;
alter table public.sbuild_work_reports add column owner_approved_by uuid;
grant insert (id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
  on public.sbuild_work_reports to authenticated;
grant update (status,foreman_approved_by) on public.sbuild_work_reports to authenticated;
create policy fixture_chain_author on public.sbuild_work_reports for insert to authenticated
  with check (worker_id = (select auth.uid()) and sbuild_private.can_access_project(project_id));
create policy fixture_chain_first_review on public.sbuild_work_reports for update to authenticated
  using (sbuild_private.can_manage_project(project_id)) with check (sbuild_private.can_manage_project(project_id));
commit;
