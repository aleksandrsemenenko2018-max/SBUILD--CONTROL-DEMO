begin;
select pg_sleep(greatest(0,extract(epoch from (:'start_at'::timestamptz - clock_timestamp()))));
select set_config('test.estimate.client', :'client_id', true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008010',true);
do $$
begin
  begin
    assert public.sbuild_finalize_work_report(md5('estimate-report-' || current_setting('test.estimate.client'))::uuid);
    insert into sbuild_private.estimate_fixture_attempts values ('accepted');
  exception when check_violation then
    if SQLERRM <> 'The report would exceed the estimate line quantity' then raise; end if;
    insert into sbuild_private.estimate_fixture_attempts values ('rejected');
  end;
end
$$;
commit;
