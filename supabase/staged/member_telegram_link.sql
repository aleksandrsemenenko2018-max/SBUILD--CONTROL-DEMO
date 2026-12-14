-- Apply after owner_telegram_link.sql. A binding opts in an account's private chat.
begin;

create table sbuild_private.member_telegram_link_challenges (
  user_id uuid primary key references public.sbuild_profiles(user_id) on delete cascade,
  code_hash bytea unique not null check (pg_catalog.octet_length(code_hash) = 32),
  expires_at timestamptz not null
);
alter table sbuild_private.member_telegram_link_challenges enable row level security;
revoke all on sbuild_private.member_telegram_link_challenges from public, anon, authenticated, service_role;

create function sbuild_private.lock_active_telegram_member(p_actor uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.sbuild_profiles profile
  where profile.user_id = p_actor and profile.active
    and profile.role in ('worker','brigadier','foreman','technical_director','commercial_director','accountant','client')
  for update;
  return found;
end;
$$;
revoke execute on function sbuild_private.lock_active_telegram_member(uuid)
  from public, anon, authenticated, service_role;

create function sbuild_private.begin_member_telegram_link()
returns table (code text) language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  raw_code text;
begin
  if not sbuild_private.lock_active_telegram_member(actor) then raise insufficient_privilege; end if;
  raw_code := pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
  insert into sbuild_private.member_telegram_link_challenges (user_id, code_hash, expires_at)
    values (actor, pg_catalog.sha256(pg_catalog.convert_to(raw_code, 'UTF8')),
      pg_catalog.clock_timestamp() + interval '10 minutes')
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at;
  return query select raw_code;
end;
$$;

create function sbuild_private.member_telegram_link_ready()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sbuild_profiles profile
    join sbuild_private.telegram_notification_bindings binding on binding.user_id = profile.user_id
    where profile.user_id = (select auth.uid()) and profile.active and binding.enabled
      and profile.role in ('worker','brigadier','foreman','technical_director','commercial_director','accountant','client')
  );
$$;

create function sbuild_private.disconnect_member_telegram()
returns boolean language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if not sbuild_private.lock_active_telegram_member(actor) then raise insufficient_privilege; end if;
  delete from sbuild_private.member_telegram_link_challenges where user_id = actor;
  delete from sbuild_private.telegram_notification_bindings where user_id = actor;
  return true;
end;
$$;

create function public.sbuild_begin_member_telegram_link()
returns table (code text) language sql security invoker set search_path = ''
as $$ select * from sbuild_private.begin_member_telegram_link() $$;

create function public.sbuild_member_telegram_link_ready()
returns boolean language sql stable security invoker set search_path = ''
as $$ select sbuild_private.member_telegram_link_ready() $$;

create function public.sbuild_disconnect_member_telegram()
returns boolean language sql security invoker set search_path = ''
as $$ select sbuild_private.disconnect_member_telegram() $$;

create function public.sbuild_redeem_member_telegram_link(p_code text, p_chat_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  digest bytea;
  actor uuid;
begin
  if p_code is null or p_code !~ '^[0-9a-f]{32}$'
    or p_chat_id is null or p_chat_id !~ '^[1-9][0-9]{0,18}$' then return false;
  end if;
  digest := pg_catalog.sha256(pg_catalog.convert_to(p_code, 'UTF8'));
  select challenge.user_id into actor from sbuild_private.member_telegram_link_challenges challenge
    where challenge.code_hash = digest;
  if not sbuild_private.lock_active_telegram_member(actor) then return false; end if;
  begin
    delete from sbuild_private.member_telegram_link_challenges challenge
      where challenge.user_id = actor and challenge.code_hash = digest
        and challenge.expires_at > pg_catalog.clock_timestamp();
    if not found then return false; end if;
    insert into sbuild_private.telegram_notification_bindings (user_id, private_chat_id, verified_at, enabled)
      values (actor, p_chat_id, pg_catalog.clock_timestamp(), true)
    on conflict (user_id) do update set private_chat_id = excluded.private_chat_id,
      verified_at = excluded.verified_at, enabled = true;
  exception when unique_violation then
    -- Binding another account's chat fails without consuming the challenge.
    return false;
  end;
  return true;
end;
$$;

revoke execute on function sbuild_private.begin_member_telegram_link(), sbuild_private.member_telegram_link_ready(),
  sbuild_private.disconnect_member_telegram(), public.sbuild_begin_member_telegram_link(),
  public.sbuild_member_telegram_link_ready(), public.sbuild_disconnect_member_telegram()
  from public, anon, authenticated, service_role;
grant execute on function sbuild_private.begin_member_telegram_link(), sbuild_private.member_telegram_link_ready(),
  sbuild_private.disconnect_member_telegram(), public.sbuild_begin_member_telegram_link(),
  public.sbuild_member_telegram_link_ready(), public.sbuild_disconnect_member_telegram() to authenticated;
revoke execute on function public.sbuild_redeem_member_telegram_link(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_redeem_member_telegram_link(text,text) to service_role;
notify pgrst, 'reload schema';
commit;
