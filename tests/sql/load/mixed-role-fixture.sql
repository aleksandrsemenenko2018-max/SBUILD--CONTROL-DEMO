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
create function sbuild_mixed_load.check_missing_photos(report_id uuid)
returns void language plpgsql as $$
begin
  perform public.sbuild_finalize_work_report(report_id);
  raise exception 'Mixed-role load invariant: missing evidence did not block final approval';
exception when check_violation then
  if sqlerrm <> 'Required photos are missing' then raise; end if;
end;
$$;
revoke execute on function sbuild_mixed_load.check_missing_photos(uuid) from public;
grant execute on function sbuild_mixed_load.check_missing_photos(uuid) to authenticated;
grant usage on schema sbuild_mixed_load to authenticated, service_role;
grant execute on function sbuild_mixed_load.require(boolean, text) to authenticated, service_role;
