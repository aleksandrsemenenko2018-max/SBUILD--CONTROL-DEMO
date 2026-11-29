-- Apply after owner_digest_schedule.sql. These RPCs never register jobs or deliver messages.
begin;

create function sbuild_private.get_owner_digest_preference()
returns table (local_hour integer, chat_ready boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  owner_id uuid := (select auth.uid());
begin
  if owner_id is null or not exists (
    select 1 from public.sbuild_profiles profile
    where profile.user_id = owner_id and profile.role = 'owner' and profile.active
  ) then
    raise insufficient_privilege using message = 'Only an active owner can read digest preferences';
  end if;
  return query select
    (select schedule.local_hour::integer from sbuild_private.owner_digest_schedule schedule
      where schedule.owner_id = owner_id),
    exists (select 1 from sbuild_private.telegram_notification_bindings binding
      where binding.user_id = owner_id and binding.enabled);
end;
$$;

create function sbuild_private.set_owner_digest_preference(p_local_hour integer)
returns table (local_hour integer, chat_ready boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  ready boolean;
begin
  select preference.chat_ready into strict ready from sbuild_private.get_owner_digest_preference() preference;
  if p_local_hour is null then
    delete from sbuild_private.owner_digest_schedule schedule where schedule.owner_id = actor;
  else
    if p_local_hour not between 0 and 23 then
      raise invalid_parameter_value using message = 'Choose a Kyiv hour from 0 through 23';
    end if;
    if not ready then
      raise object_not_in_prerequisite_state using message = 'An enabled, verified personal chat is required';
    end if;
    insert into sbuild_private.owner_digest_schedule (owner_id, local_hour)
      values (actor, p_local_hour::smallint)
    on conflict (owner_id) do update set local_hour = excluded.local_hour;
  end if;
  return query select preference.local_hour, preference.chat_ready
    from sbuild_private.get_owner_digest_preference() preference;
end;
$$;

create function public.sbuild_get_owner_digest_preference()
returns table (local_hour integer, chat_ready boolean)
language sql stable security invoker set search_path = ''
as $$ select * from sbuild_private.get_owner_digest_preference() $$;

create function public.sbuild_set_owner_digest_preference(p_local_hour integer)
returns table (local_hour integer, chat_ready boolean)
language sql volatile security invoker set search_path = ''
as $$ select * from sbuild_private.set_owner_digest_preference(p_local_hour) $$;

revoke execute on function sbuild_private.get_owner_digest_preference(),
  sbuild_private.set_owner_digest_preference(integer), public.sbuild_get_owner_digest_preference(),
  public.sbuild_set_owner_digest_preference(integer) from public, anon, service_role;
grant execute on function sbuild_private.get_owner_digest_preference(),
  sbuild_private.set_owner_digest_preference(integer), public.sbuild_get_owner_digest_preference(),
  public.sbuild_set_owner_digest_preference(integer) to authenticated;
notify pgrst, 'reload schema';
commit;
