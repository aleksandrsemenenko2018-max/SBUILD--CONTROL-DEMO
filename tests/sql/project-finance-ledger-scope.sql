-- Model an owner whose existing project authorization covers only assigned projects.
begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000009832'),('00000000-0000-4000-8000-000000009833');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009834','Scoped owner A','owner',true),
 ('00000000-0000-4000-8000-000000009835','Scoped owner B','owner',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009832','00000000-0000-4000-8000-000000009834'),
 ('00000000-0000-4000-8000-000000009833','00000000-0000-4000-8000-000000009835');
create or replace function sbuild_private.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.sbuild_project_members m where m.project_id=pid and m.user_id=(select auth.uid()))
$$;
set local role authenticated;
do $$
declare
  first_project constant uuid := '00000000-0000-4000-8000-000000009832';
  other_project constant uuid := '00000000-0000-4000-8000-000000009833';
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009835',true);
  perform public.sbuild_record_project_finance_entry(gen_random_uuid(),other_project,'customer_advance',
    5678,'2026-12-14','Second site',null);
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009834',true);
  perform public.sbuild_record_project_finance_entry(gen_random_uuid(),first_project,'customer_advance',
    1234,'2026-12-14','First site',null);
  assert (select array_agg(project_id) from public.sbuild_project_finance_ledger) = array[first_project];
  assert (select array_agg(project_id) from public.sbuild_project_finance_history) = array[first_project];
  assert (select array_agg(project_id) from public.sbuild_project_finance_balances where advance_cents='1234') = array[first_project];
  assert not exists (select 1 from public.sbuild_project_finance_balances where project_id=other_project);
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009835',true);
  assert (select array_agg(project_id) from public.sbuild_project_finance_history) = array[other_project];
end;
$$;
rollback;
