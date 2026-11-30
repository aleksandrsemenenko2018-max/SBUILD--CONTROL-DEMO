-- Applied only to the disposable PostgreSQL container in run-synthetic-load.sh.
begin;
do $$ begin
  if current_database() <> 'sbuild_warehouse_test'
    or to_regclass('public.sbuild_inventory_movements') is null
    or to_regnamespace('sbuild_test_load') is not null then
    raise exception 'Use a fresh disposable warehouse fixture';
  end if;
end $$;

create schema sbuild_test_load;
grant usage on schema sbuild_test_load to authenticated;
create table sbuild_test_load.attempts (
  stage integer not null,
  outcome text not null check (outcome in ('issued','empty','denied'))
);
grant insert on sbuild_test_load.attempts to authenticated;

create function sbuild_test_load.issue_stock(stage integer, client_number integer)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000000010';
  operation uuid := gen_random_uuid();
  material text := 'Synthetic load mortar ' || stage;
  authorized boolean := client_number % 4 <> 0;
  movement uuid;
  outcome text;
begin
  perform set_config('request.jwt.claim.sub', case when authorized
    then '00000000-0000-4000-8000-000000000002' else '00000000-0000-4000-8000-000000000003' end, true);
  begin
    movement := public.sbuild_record_inventory_once(operation, pid, 'issue', material, 'kg', 1);
    if not authorized then raise exception 'An unprivileged session issued inventory'; end if;
    if movement is null or public.sbuild_record_inventory_once(operation, pid, 'issue', material, 'kg', 1)
      is distinct from movement then
      raise exception 'Repeated issue did not return the same movement';
    end if;
    outcome := 'issued';
  exception
    when insufficient_privilege then
      if authorized then raise; end if;
      outcome := 'denied';
    when invalid_parameter_value then
      if not authorized or sqlerrm <> 'Insufficient stock' then raise; end if;
      outcome := 'empty';
  end;
  insert into sbuild_test_load.attempts values (stage, outcome);
end;
$$;
revoke execute on function sbuild_test_load.issue_stock(integer, integer) from public;
grant execute on function sbuild_test_load.issue_stock(integer, integer) to authenticated;
commit;
