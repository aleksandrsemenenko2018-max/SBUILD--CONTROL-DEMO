-- Disposable Cron registration stub. No pg_cron extension, clock or network is used.
begin;
do $$ begin
  if to_regnamespace('cron') is not null then
    raise exception 'Use an empty disposable scheduler-activation database';
  end if;
end $$;
create schema cron;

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

commit;
