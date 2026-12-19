-- Apply after client_report_charges.sql. Existing roles and RPC signatures are unchanged.
begin;

alter policy client_report_charges_read on public.sbuild_client_report_charges
  using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));
alter policy client_report_charges_create on public.sbuild_client_report_charges
  with check ((select sbuild_private.is_owner()) and approved_by=(select auth.uid())
    and sbuild_private.can_access_project(project_id));

create or replace function sbuild_private.revoke_client_report_charge(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if sbuild_private.is_owner() is distinct from true or (select auth.uid()) is null then
    raise insufficient_privilege using message='Only an active owner may revoke a client charge';
  end if;
  update public.sbuild_client_report_charges charge
    set revoked_at=statement_timestamp(), revoked_by=(select auth.uid())
    where charge.id=p_id and charge.revoked_at is null
      and sbuild_private.can_access_project(charge.project_id) is true;
end;
$$;

commit;
