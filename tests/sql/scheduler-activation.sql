do $$
begin
  if (select count(*) from cron.activation_test_jobs) <> 2 then
    raise exception 'Expected only the named weekly report and owner digest jobs';
  end if;
  if not exists (select 1 from cron.activation_test_jobs
    where job_name = 'sbuild-client-report-snapshots' and expression = '0 6,7,8 * * 1'
    and command = 'select public.sbuild_capture_client_report_week();' and registrations = 2) then
    raise exception 'Wrong schedule or command for the weekly Kyiv client snapshot';
  end if;
  if not exists (select 1 from cron.activation_test_jobs
    where job_name = 'sbuild-owner-digests' and expression = '0 * * * *'
    and command = 'select sbuild_private.enqueue_scheduled_owner_digests();' and registrations = 2) then
    raise exception 'Wrong schedule or command for the hourly owner digest check';
  end if;
  if exists (select 1 from sbuild_private.activation_test_calls) then
    raise exception 'Cron registration must not execute the commands';
  end if;
end;
$$;

-- Verify the allowlisted stored commands run using the actual job SQL.
select command from cron.activation_test_jobs order by job_name
\gexec

do $$
begin
  if (select array_agg(callback order by callback) from sbuild_private.activation_test_calls)
    is distinct from array['current-owner-digests', 'previous-kyiv-week'] then
    raise exception 'Cron commands did not invoke the stub callbacks with their expected defaults';
  end if;
end;
$$;
