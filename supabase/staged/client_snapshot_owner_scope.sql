-- Customer delivery keeps its existing explicit grant path. Scope direct owner reads.
begin;
alter policy client_report_owner_read on public.sbuild_client_report_snapshots
  using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));
commit;
