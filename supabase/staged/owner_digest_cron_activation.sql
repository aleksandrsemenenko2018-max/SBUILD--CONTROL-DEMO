-- Optional activation in an isolated environment with pg_cron already enabled.
-- Run as the database role that owns enqueue_scheduled_owner_digests.
begin;
do $$
begin
  if current_setting('cron.timezone', true) is null
    or current_setting('cron.timezone', true) not in ('GMT', 'UTC', 'Etc/UTC') then
    raise invalid_parameter_value using message = 'Supabase Cron must use UTC to register the owner digest job';
  end if;
end;
$$;

select cron.schedule(
  'sbuild-owner-digests',
  '0 * * * *',
  $$select sbuild_private.enqueue_scheduled_owner_digests();$$
);
commit;
