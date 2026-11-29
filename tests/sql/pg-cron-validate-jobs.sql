do $$
begin
  if (select count(*) from cron.job) <> 2 then
    raise exception 'Repeated registration did not leave exactly two named pg_cron jobs';
  end if;
  if not exists (select 1 from cron.job
    where jobname = 'sbuild-client-report-snapshots' and schedule = '0 6,7,8 * * 1'
      and command = 'select public.sbuild_capture_client_report_week();'
      and active and username = current_user and database = current_database()) then
    raise exception 'pg_cron did not register the weekly customer snapshot';
  end if;
  if not exists (select 1 from cron.job
    where jobname = 'sbuild-owner-digests' and schedule = '0 * * * *'
      and command = 'select sbuild_private.enqueue_scheduled_owner_digests();'
      and active and username = current_user and database = current_database()) then
    raise exception 'pg_cron did not register the hourly owner digest check';
  end if;
end;
$$;
