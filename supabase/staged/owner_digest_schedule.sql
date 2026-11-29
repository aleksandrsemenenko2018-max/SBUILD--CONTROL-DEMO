-- Apply after telegram_notification_delivery.sql. This migration registers no cron jobs.
begin;

create table sbuild_private.owner_digest_schedule (
  owner_id uuid primary key references public.sbuild_profiles(user_id) on delete cascade,
  local_hour smallint not null check (local_hour between 0 and 23)
);
alter table sbuild_private.owner_digest_schedule enable row level security;
revoke all on sbuild_private.owner_digest_schedule from public, anon, authenticated, service_role;

create function sbuild_private.enqueue_scheduled_owner_digests(p_now timestamptz default statement_timestamp())
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  local_now timestamp := timezone('Europe/Kyiv', p_now);
  local_day date := local_now::date;
  candidate record;
  processed integer := 0;
begin
  if p_now is null or not isfinite(p_now) then
    raise invalid_parameter_value using message = 'A finite scheduler timestamp is required';
  end if;

  for candidate in
    select schedule.owner_id
    from sbuild_private.owner_digest_schedule schedule
    join public.sbuild_profiles profile on profile.user_id = schedule.owner_id and profile.active and profile.role = 'owner'
    join sbuild_private.telegram_notification_bindings binding on binding.user_id = schedule.owner_id and binding.enabled
    where schedule.local_hour <= extract(hour from local_now)
      and not exists (
        select 1 from sbuild_private.project_notification_events event
        where event.entity_type = 'owner_digest' and event.entity_id = schedule.owner_id and event.digest_day = local_day
      )
    order by schedule.owner_id
  loop
    perform sbuild_private.enqueue_project_notification(
      'owner_digest', candidate.owner_id, null, candidate.owner_id, 'direct', '{"summary_in_app":true}', local_day
    );
    processed := processed + 1;
  end loop;

  return processed;
end;
$$;
revoke execute on function sbuild_private.enqueue_scheduled_owner_digests(timestamptz)
  from public, anon, authenticated, service_role;
commit;
