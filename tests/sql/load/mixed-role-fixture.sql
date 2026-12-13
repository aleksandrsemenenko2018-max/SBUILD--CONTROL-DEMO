-- Fresh disposable copy of the application's work/report/payroll SQL fixture.
create schema sbuild_mixed_load;
create table sbuild_mixed_load.scenarios (
  level integer not null,
  client_no integer not null,
  project_id uuid not null default gen_random_uuid(),
  zone_id uuid not null default gen_random_uuid(),
  report_id uuid not null default gen_random_uuid(),
  worker_id uuid not null default gen_random_uuid(),
  foreman_id uuid not null default gen_random_uuid(),
  accountant_id uuid not null default gen_random_uuid(),
  owner_id uuid not null default gen_random_uuid(),
  primary key (level, client_no)
);

create function sbuild_mixed_load.require(passed boolean, expectation text)
returns void language plpgsql as $$
begin
  if passed is distinct from true then
    raise exception 'Mixed-role load invariant: %', expectation;
  end if;
end;
$$;
grant usage on schema sbuild_mixed_load to authenticated, service_role;
grant execute on function sbuild_mixed_load.require(boolean, text) to authenticated, service_role;
