do $$
begin
  assert (select count(*) from sbuild_private.publication_fixture_attempts) = 8;
  assert (select count(*) from sbuild_private.publication_fixture_attempts where accepted) = 1;
  assert (select count(distinct (period_start, period_end))
    from sbuild_private.publication_fixture_attempts) = 2;
  assert (select count(*) from sbuild_private.client_operation_publications
    where operation_id = '00000000-0000-4000-8000-000000008530') = 1;
  assert exists (
    select 1 from sbuild_private.client_operation_publications p
    join sbuild_private.publication_fixture_attempts a using (period_start, period_end)
    where p.operation_id = '00000000-0000-4000-8000-000000008530' and a.accepted
  );
end $$;

-- Verify the public export RPC, including an empty losing window, under an owner JWT.
begin;
select set_config('publication_fixture.period_end', (select max(period_end)::text
  from sbuild_private.publication_fixture_attempts), true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000911',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000008501';
  close_day constant date := current_setting('publication_fixture.period_end')::date;
  line record;
begin
  select * into strict line from (
    select * from public.sbuild_client_operation_lines(project, close_day - 4, close_day)
    union all
    select * from public.sbuild_client_operation_lines(project, close_day - 6, close_day)
  ) both_periods;
  assert line.operation_id = '00000000-0000-4000-8000-000000008530';
  assert line.quantity = 100 and line.unit = 'm²' and line.subtotal = 1250000;
end $$;
rollback;

drop trigger pause_publication_fixture on sbuild_private.client_operation_publications;
drop function sbuild_private.pause_publication_fixture();
