-- Keep standard transport posting and the two endpoint history separate in the test DB.
begin;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000009801'),('00000000-0000-4000-8000-000000009802'),
 ('00000000-0000-4000-8000-000000009803');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009811','Active owner','owner',true),
 ('00000000-0000-4000-8000-000000009812','Project foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009813','Inactive owner','owner',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009812'),
 ('00000000-0000-4000-8000-000000009802','00000000-0000-4000-8000-000000009812');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
do $$
declare
  origin constant uuid := '00000000-0000-4000-8000-000000009801';
  destination constant uuid := '00000000-0000-4000-8000-000000009802';
  unrelated constant uuid := '00000000-0000-4000-8000-000000009803';
  trip constant uuid := '00000000-0000-4000-8000-000000009821';
  legacy constant uuid := '00000000-0000-4000-8000-000000009822';
  correction constant uuid := '00000000-0000-4000-8000-000000009823';
  travel_day constant date := '2026-01-05';
begin
  assert public.sbuild_record_inter_project_transport(trip,origin,destination,destination,38550,travel_day,' Travel ') = trip;
  assert public.sbuild_record_inter_project_transport(trip,origin,destination,destination,38550,travel_day,'Travel') = trip;
  begin
    perform public.sbuild_record_inter_project_transport(trip,destination,origin,destination,38550,travel_day,'Travel');
    raise exception 'A retry changed the two endpoints';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_record_inter_project_transport(trip,origin,destination,origin,38550,travel_day,'Travel');
    raise exception 'A retry moved the charge to the other project';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_record_inter_project_transport(gen_random_uuid(),origin,origin,origin,1,travel_day,'Invalid trip');
    raise exception 'Trip used one project for both endpoints';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_record_inter_project_transport(gen_random_uuid(),origin,destination,unrelated,1,travel_day,'Wrong charge');
    raise exception 'Trip was charged to an unrelated project';
  exception when invalid_parameter_value then null; end;

  assert public.sbuild_record_project_finance_entry(legacy,unrelated,'transport_expense',2150,travel_day,'Ordinary fuel',null) = legacy;
  begin
    perform public.sbuild_record_inter_project_transport(legacy,origin,unrelated,unrelated,2150,travel_day,'Ordinary fuel');
    raise exception 'A typed trip attached endpoints to a historical ordinary fuel entry';
  exception when unique_violation then null; end;
  assert (select transport_cents from public.sbuild_project_finance_balances where project_id = destination) = '38550';
  assert not exists (select 1 from public.sbuild_project_finance_balances where project_id = origin);
  assert (select sum(transport_cents::numeric) from public.sbuild_project_finance_balances) = 40700;
  assert (select count(*) from public.sbuild_project_transport_history where ledger_entry_id = trip) = 1;
  assert exists (select 1 from public.sbuild_project_transport_history
    where ledger_entry_id = trip and from_project_id = origin and to_project_id = destination
      and charge_project_id = destination and amount_cents = 38550 and not reversed);

  assert public.sbuild_record_project_finance_entry(correction,destination,'reversal',null,travel_day,'Correct entry',trip) = correction;
  assert (select sum(transport_cents::numeric) from public.sbuild_project_finance_balances) = 2150;
  assert exists (select 1 from public.sbuild_project_transport_history where ledger_entry_id = trip and reversed);
end;
$$;

do $$
declare
  actor uuid;
begin
  foreach actor in array array[
    '00000000-0000-4000-8000-000000009812','00000000-0000-4000-8000-000000009813']::uuid[] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    assert not exists (select 1 from public.sbuild_project_transport_history);
    begin
      perform public.sbuild_record_inter_project_transport(gen_random_uuid(),'00000000-0000-4000-8000-000000009801',
        '00000000-0000-4000-8000-000000009802','00000000-0000-4000-8000-000000009802',1,'2026-01-05','Unapproved');
      raise exception 'A nonowner or inactive profile posted a trip';
    exception when insufficient_privilege then null; end;
  end loop;
end;
$$;
rollback;
