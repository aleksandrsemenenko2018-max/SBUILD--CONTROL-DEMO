-- Callbacks shared by the Cron stub and real pg_cron acceptance scenarios.
begin;
do $$ begin
  if to_regnamespace('sbuild_private') is not null
    or to_regprocedure('public.sbuild_capture_client_report_week(date,uuid,text)') is not null then
    raise exception 'Use an empty disposable scheduler-activation database';
  end if;
end $$;
create schema sbuild_private;
create table sbuild_private.activation_test_calls (
  callback text not null,
  scheduler_role name not null default current_user
);
create function public.sbuild_capture_client_report_week(
  p_week_start date default null,
  p_project_id uuid default null,
  p_time_zone text default 'Europe/Kyiv'
) returns bigint language sql as $$
  insert into sbuild_private.activation_test_calls (callback)
  values (case when p_week_start is null and p_project_id is null and p_time_zone = 'Europe/Kyiv'
    then 'previous-kyiv-week' else 'unexpected-week-inputs' end)
  returning 1::bigint
$$;
create function sbuild_private.enqueue_scheduled_owner_digests(
  p_now timestamptz default statement_timestamp()
) returns integer language sql as $$
  insert into sbuild_private.activation_test_calls (callback)
  values (case when p_now = statement_timestamp() then 'current-owner-digests' else 'unexpected-digest-instant' end)
  returning 1
$$;
commit;
