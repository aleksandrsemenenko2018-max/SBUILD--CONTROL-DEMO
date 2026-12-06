-- Hosted baseline request and movement policies are represented only in the test clone.
begin;
do $$ begin
  if current_database() <> 'sbuild_delegated_payroll_chain_test' then
    raise exception 'Use the disposable staged-workflow clone';
  end if;
end $$;
alter table public.sbuild_material_requests enable row level security;
alter table public.sbuild_inventory_movements enable row level security;
grant insert (id,project_id,zone_id,status) on public.sbuild_material_requests to authenticated;
create policy fixture_procurement_read on public.sbuild_material_requests for select to authenticated
  using (sbuild_private.can_access_project(project_id));
create policy fixture_procurement_request on public.sbuild_material_requests for insert to authenticated
  with check (status = 'requested' and sbuild_private.can_access_project(project_id));
create policy fixture_procurement_update on public.sbuild_material_requests for update to authenticated
  using (sbuild_private.can_manage_project(project_id)) with check (sbuild_private.can_manage_project(project_id));
create policy fixture_procurement_movements on public.sbuild_inventory_movements for select to authenticated
  using (sbuild_private.can_access_project(project_id));
commit;
