-- Apply after owner_digest_preferences.sql. This migration registers no jobs.
begin;
alter table sbuild_private.owner_digest_schedule
  add column interval_days smallint not null default 1 check (interval_days between 1 and 3);

create or replace function sbuild_private.enqueue_scheduled_owner_digests(p_now timestamptz default statement_timestamp())
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  local_now timestamp := timezone('Europe/Kyiv',p_now);
  local_day date := local_now::date;
  candidate uuid;
  processed integer := 0;
begin
  if p_now is null or not isfinite(p_now) then
    raise invalid_parameter_value using message='A finite scheduler timestamp is required';
  end if;
  for candidate in
    select owner_id from sbuild_private.owner_digest_schedule
    where local_hour<=extract(hour from local_now) order by owner_id
  loop
    -- Match the queue writer's lock, including direct digest enqueue operations.
    perform pg_advisory_xact_lock(hashtextextended('sbuild-notification:owner_digest:' || candidate,0));
    if not exists (
      select 1 from sbuild_private.owner_digest_schedule schedule
      join public.sbuild_profiles profile on profile.user_id=schedule.owner_id and profile.active and profile.role='owner'
      join sbuild_private.telegram_notification_bindings binding on binding.user_id=schedule.owner_id and binding.enabled
      where schedule.owner_id=candidate and schedule.local_hour<=extract(hour from local_now)
        and not exists (
          select 1 from sbuild_private.project_notification_events event where event.entity_type='owner_digest'
            and event.entity_id=candidate and event.digest_day > local_day-schedule.interval_days
        )
    ) then continue; end if;
    perform sbuild_private.enqueue_project_notification(
      'owner_digest',candidate,null,candidate,'direct','{"summary_in_app":true}',local_day
    );
    processed := processed+1;
  end loop;
  return processed;
end;
$$;

create function public.sbuild_get_owner_digest_preferences_v2()
returns table(local_hour integer,chat_ready boolean,interval_days integer)
language sql stable security definer set search_path = '' as $$
  select pref.local_hour,pref.chat_ready,coalesce(schedule.interval_days,1)::integer
  from sbuild_private.get_owner_digest_preference() pref
  left join sbuild_private.owner_digest_schedule schedule on schedule.owner_id=(select auth.uid())
$$;

create function public.sbuild_set_owner_digest_preferences_v2(p_local_hour integer,p_interval_days integer)
returns table(local_hour integer,chat_ready boolean,interval_days integer)
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from sbuild_private.get_owner_digest_preference();
  if (p_local_hour is not null and p_interval_days is null)
    or (p_interval_days is not null and p_interval_days not between 1 and 3) then
    raise invalid_parameter_value using message='Choose a digest interval from 1 through 3 days';
  end if;
  perform 1 from sbuild_private.set_owner_digest_preference(p_local_hour);
  if p_local_hour is not null then
    update sbuild_private.owner_digest_schedule schedule set interval_days=p_interval_days
       where schedule.owner_id=(select auth.uid());
  end if;
  return query select * from public.sbuild_get_owner_digest_preferences_v2();
end;
$$;
revoke execute on function public.sbuild_get_owner_digest_preferences_v2(),
  public.sbuild_set_owner_digest_preferences_v2(integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_get_owner_digest_preferences_v2(),
  public.sbuild_set_owner_digest_preferences_v2(integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
