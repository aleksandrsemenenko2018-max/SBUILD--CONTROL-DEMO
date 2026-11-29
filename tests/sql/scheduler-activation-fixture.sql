-- Disposable Cron registration stub. No pg_cron extension, clock or network is used.
begin;
do $$ begin
  if to_regnamespace('cron') is not null
    or to_regnamespace('sbuild_private') is not null
    or to_regprocedure('public.sbuild_capture_client_report_week(date,uuid,text)') is not null then
    raise exception 'Use an empty disposable scheduler-activation database';
  end if;
end $$;
create schema cron;
create schema sbuild_private;

create table cron.activation_test_jobs (
  job_id bigint generated always as identity primary key,
  job_name text not null unique,
  expression text not null,
  command text not null,
  registrations integer not null default 1
);
create function cron.schedule(p_name text, p_expression text, p_command text)
returns bigint language sql as $$
  insert into cron.activation_test_jobs as job (job_name, expression, command)
  values (p_name, p_expression, p_command)
  on conflict (job_name) do update set
    expression = excluded.expression, command = excluded.command, registrations = job.registrations + 1
  returning job_id
$$;

create table sbuild_private.activation_test_calls (callback text not null);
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
