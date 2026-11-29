-- Apply after owner_digest_preferences.sql. This file provisions no chat and sends no message.
begin;

create table sbuild_private.owner_telegram_link_challenges (
  owner_id uuid primary key references public.sbuild_profiles(user_id) on delete cascade,
  code_hash bytea unique not null check (pg_catalog.octet_length(code_hash) = 32),
  expires_at timestamptz not null
);
alter table sbuild_private.owner_telegram_link_challenges enable row level security;
revoke all on sbuild_private.owner_telegram_link_challenges from public, anon, authenticated, service_role;

create function sbuild_private.lock_active_owner(actor uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.sbuild_profiles profile
  where profile.user_id = actor and profile.active and profile.role = 'owner'
  for update;
  return found;
end;
$$;
revoke execute on function sbuild_private.lock_active_owner(uuid) from public, anon, authenticated, service_role;

create function sbuild_private.begin_owner_telegram_link()
returns table (code text)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  raw_code text;
begin
  if not sbuild_private.lock_active_owner(actor) then
    raise insufficient_privilege using message = 'Only an active owner can link a personal chat';
  end if;
  raw_code := pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
  insert into sbuild_private.owner_telegram_link_challenges (owner_id, code_hash, expires_at)
    values (actor, pg_catalog.sha256(pg_catalog.convert_to(raw_code, 'UTF8')),
      pg_catalog.clock_timestamp() + interval '10 minutes')
  on conflict (owner_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at;
  return query select raw_code;
end;
$$;

create function sbuild_private.disconnect_owner_telegram()
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
begin
  if not sbuild_private.lock_active_owner(actor) then
    raise insufficient_privilege using message = 'Only an active owner can disconnect a personal chat';
  end if;
  delete from sbuild_private.owner_telegram_link_challenges challenge where challenge.owner_id = actor;
  delete from sbuild_private.owner_digest_schedule schedule where schedule.owner_id = actor;
  delete from sbuild_private.telegram_notification_bindings binding where binding.user_id = actor;
  return true;
end;
$$;

create function public.sbuild_begin_owner_telegram_link()
returns table (code text) language sql security invoker set search_path = ''
as $$ select * from sbuild_private.begin_owner_telegram_link() $$;

create function public.sbuild_disconnect_owner_telegram()
returns boolean language sql security invoker set search_path = ''
as $$ select sbuild_private.disconnect_owner_telegram() $$;

create function public.sbuild_redeem_owner_telegram_link(p_code text, p_chat_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  digest bytea;
  actor uuid;
begin
  if p_code is null or p_code !~ '^[0-9a-f]{32}$'
    or p_chat_id is null or p_chat_id !~ '^[1-9][0-9]{0,18}$' then
    return false;
  end if;
  digest := pg_catalog.sha256(pg_catalog.convert_to(p_code, 'UTF8'));
  select challenge.owner_id into actor
  from sbuild_private.owner_telegram_link_challenges challenge where challenge.code_hash = digest;
  if not sbuild_private.lock_active_owner(actor) then return false; end if;
  if exists (
    select 1 from sbuild_private.telegram_notification_bindings binding
    where binding.private_chat_id = p_chat_id and binding.user_id <> actor
  ) then
    return false;
  end if;

  begin
    -- Recheck under the owner lock so rotation, expiry and unlinking invalidate the old challenge.
    delete from sbuild_private.owner_telegram_link_challenges challenge
    where challenge.owner_id = actor and challenge.code_hash = digest
      and challenge.expires_at > pg_catalog.clock_timestamp();
    if not found then return false; end if;

    insert into sbuild_private.telegram_notification_bindings (user_id, private_chat_id, verified_at, enabled)
      values (actor, p_chat_id, pg_catalog.clock_timestamp(), true)
    on conflict (user_id) do update set private_chat_id = excluded.private_chat_id,
      verified_at = excluded.verified_at, enabled = true;
  exception when unique_violation then
    -- The other owner keeps the chat. Roll back consumption so this owner can use a different chat.
    return false;
  end;
  delete from sbuild_private.owner_digest_schedule schedule where schedule.owner_id = actor;
  return true;
end;
$$;

-- Serialize an explicit schedule change with unlinking and rebinding.
create or replace function sbuild_private.set_owner_digest_preference(p_local_hour integer)
returns table (local_hour integer, chat_ready boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  ready boolean;
begin
  if not sbuild_private.lock_active_owner(actor) then
    raise insufficient_privilege using message = 'Only an active owner can set digest preferences';
  end if;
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

revoke execute on function sbuild_private.begin_owner_telegram_link(), sbuild_private.disconnect_owner_telegram(),
  public.sbuild_begin_owner_telegram_link(), public.sbuild_disconnect_owner_telegram()
  from public, anon, service_role;
grant execute on function sbuild_private.begin_owner_telegram_link(), sbuild_private.disconnect_owner_telegram(),
  public.sbuild_begin_owner_telegram_link(), public.sbuild_disconnect_owner_telegram()
  to authenticated;
revoke execute on function public.sbuild_redeem_owner_telegram_link(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_redeem_owner_telegram_link(text,text) to service_role;
notify pgrst, 'reload schema';
commit;
