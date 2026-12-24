-- The finance ledger views use invoker security, inheriting this per-project rule.
begin;
alter policy project_finance_ledger_owner_read
  on public.sbuild_project_finance_ledger
  using ((select sbuild_private.is_finance_owner()) and sbuild_private.can_access_project(project_id));
commit;
