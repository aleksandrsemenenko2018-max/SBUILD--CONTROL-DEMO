begin;
select set_config('sbuild_test_load.level', :'level', true);
select set_config('sbuild_test_load.repetitions', :'repetitions', true);
select set_config('sbuild_test_load.stock', :'stock', true);
do $$
declare
  level integer := current_setting('sbuild_test_load.level')::integer;
  repetitions integer := current_setting('sbuild_test_load.repetitions')::integer;
  expected_issued integer := current_setting('sbuild_test_load.stock')::integer;
  expected_denied integer := ((level + 3) / 4) * repetitions;
  expected_shortage integer := level * repetitions - expected_issued - expected_denied;
  actual_issued bigint;
  actual_denied bigint;
  actual_shortage bigint;
  balance numeric;
  inventory_issues bigint;
begin
  select count(*) filter (where outcome = 'issued'), count(*) filter (where outcome = 'denied'),
    count(*) filter (where outcome = 'empty') into actual_issued, actual_denied, actual_shortage
  from sbuild_test_load.attempts where stage = level;
  select sum(quantity), count(*) filter (where kind = 'issue') into balance, inventory_issues
  from public.sbuild_inventory_movements where project_id = '00000000-0000-4000-8000-000000000010'
    and material_name = 'Synthetic load mortar ' || level;
  if row(actual_issued, actual_denied, actual_shortage, balance, inventory_issues)
    is distinct from row(expected_issued::bigint, expected_denied::bigint, expected_shortage::bigint, 0::numeric, expected_issued::bigint) then
    raise exception 'Unexpected load outcome for % clients: issued %, denied %, short %, balance %, movements %',
      level, actual_issued, actual_denied, actual_shortage, balance, inventory_issues;
  end if;
  raise notice 'Validated % clients: % issued, % denied, % out-of-stock, zero balance',
    level, actual_issued, actual_denied, actual_shortage;
end;
$$;
commit;
