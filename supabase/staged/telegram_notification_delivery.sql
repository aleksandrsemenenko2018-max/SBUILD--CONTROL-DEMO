-- Stage after the project notification queue. This migration does not provision chat bindings or a schedule.
begin;

create table sbuild_private.telegram_notification_bindings (
  user_id uuid primary key references public.sbuild_profiles(user_id),
  private_chat_id text not null unique check (private_chat_id ~ '^[1-9][0-9]{0,18}$'),
  verified_at timestamptz not null,
  enabled boolean not null default false
);
create table sbuild_private.telegram_notification_fanout (
  event_id uuid primary key references sbuild_private.project_notification_events(id)
);
create table sbuild_private.telegram_notification_deliveries (
  event_id uuid not null references sbuild_private.project_notification_events(id),
  recipient_id uuid not null,
  state text not null default 'pending' check (state in ('pending', 'sending', 'sent', 'skipped', 'uncertain')),
  reservation uuid,
  telegram_message_id bigint,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (event_id, recipient_id),
  check ((state = 'sending') = (reservation is not null)),
  check ((state = 'sent') = (telegram_message_id is not null)),
  check (telegram_message_id is null or telegram_message_id > 0)
);
alter table sbuild_private.telegram_notification_bindings enable row level security;
alter table sbuild_private.telegram_notification_fanout enable row level security;
alter table sbuild_private.telegram_notification_deliveries enable row level security;
revoke all on sbuild_private.telegram_notification_bindings, sbuild_private.telegram_notification_fanout,
  sbuild_private.telegram_notification_deliveries from public, anon, authenticated, service_role;

create function sbuild_private.telegram_notification_recipients(eid uuid)
returns table (recipient_id uuid, chat_id text)
language sql stable security invoker set search_path = '' as $$
  select profile.user_id, binding.private_chat_id
  from sbuild_private.project_notification_events event
  join public.sbuild_profiles profile on profile.active
  join sbuild_private.telegram_notification_bindings binding on binding.user_id = profile.user_id and binding.enabled
  where event.id = eid and binding.verified_at <= event.created_at and (
    (event.entity_type = 'owner_digest' and profile.role = 'owner' and profile.user_id = event.recipient_id)
    or (event.project_id is not null and (
      (event.audience = 'direct' and profile.user_id = event.recipient_id and (
        profile.role = 'owner' or exists (
          select 1 from public.sbuild_project_members member
          where member.project_id = event.project_id and member.user_id = profile.user_id
        )
      ))
      or (event.audience = 'owners' and profile.role = 'owner')
      or (event.audience = 'project_managers' and (profile.role = 'owner' or (
        profile.role = 'foreman' and exists (
          select 1 from public.sbuild_project_members member
          where member.project_id = event.project_id and member.user_id = profile.user_id
        )
      )))
    ))
  )
$$;
revoke execute on function sbuild_private.telegram_notification_recipients(uuid) from public, anon, authenticated, service_role;

create function public.sbuild_claim_telegram_notification_event()
returns table (
  event_id uuid, entity_type text, payload_version smallint, lease_token uuid
)
language plpgsql security definer set search_path = '' as $$
declare
  claimed record;
begin
  select * into claimed from sbuild_private.claim_project_notifications(1);
  if not found then return; end if;
  insert into sbuild_private.telegram_notification_fanout (event_id) values (claimed.event_id)
  on conflict do nothing;
  if found then
    insert into sbuild_private.telegram_notification_deliveries (event_id, recipient_id)
    select claimed.event_id, target.recipient_id from sbuild_private.telegram_notification_recipients(claimed.event_id) target;
  end if;
  return query select claimed.event_id, claimed.entity_type, claimed.payload_version, claimed.lease_token;
end;
$$;

create function public.sbuild_reserve_telegram_notification_delivery(p_event_id uuid, p_lease_token uuid)
returns table (recipient_id uuid, chat_id text)
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from sbuild_private.project_notification_events event
  where event.id = p_event_id and event.state = 'leased' and event.lease_token = p_lease_token
    and event.lease_until > clock_timestamp()
  for update;
  if not found then raise insufficient_privilege using message = 'A current notification lease is required'; end if;

  -- Never repeat a send whose worker disappeared after creating its durable reservation.
  update sbuild_private.telegram_notification_deliveries delivery
  set state = 'uncertain', reservation = null, updated_at = clock_timestamp()
  where delivery.event_id = p_event_id and delivery.state = 'sending'
    and delivery.reservation is distinct from p_lease_token;
  update sbuild_private.telegram_notification_deliveries delivery
  set state = 'skipped', updated_at = clock_timestamp()
  where delivery.event_id = p_event_id and delivery.state = 'pending' and not exists (
    select 1 from sbuild_private.telegram_notification_recipients(p_event_id) target
    where target.recipient_id = delivery.recipient_id
  );

  return query
  with candidate as (
    select delivery.recipient_id, target.chat_id
    from sbuild_private.telegram_notification_deliveries delivery
    join sbuild_private.telegram_notification_recipients(p_event_id) target on target.recipient_id = delivery.recipient_id
    where delivery.event_id = p_event_id and delivery.state = 'pending'
    order by delivery.recipient_id for update of delivery skip locked limit 1
  )
  update sbuild_private.telegram_notification_deliveries delivery
  set state = 'sending', reservation = p_lease_token, updated_at = clock_timestamp()
  from candidate
  where delivery.event_id = p_event_id and delivery.recipient_id = candidate.recipient_id
  returning delivery.recipient_id, candidate.chat_id;
end;
$$;

create function public.sbuild_settle_telegram_notification_delivery(
  p_event_id uuid, p_recipient_id uuid, p_lease_token uuid, p_result text, p_message_id bigint default null
)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_result is null or p_result not in ('sent', 'retry', 'skipped', 'uncertain')
    or (p_result = 'sent' and (p_message_id is null or p_message_id <= 0))
    or (p_result <> 'sent' and p_message_id is not null) then
    raise invalid_parameter_value using message = 'Invalid notification result';
  end if;
  update sbuild_private.telegram_notification_deliveries delivery
  set state = case when p_result = 'retry' then 'pending' else p_result end,
    telegram_message_id = p_message_id, reservation = null, updated_at = clock_timestamp()
  where delivery.event_id = p_event_id and delivery.recipient_id = p_recipient_id
    and delivery.state = 'sending' and delivery.reservation = p_lease_token
    and exists (select 1 from sbuild_private.project_notification_events event
      where event.id = p_event_id and event.state = 'leased'
        and event.lease_token = p_lease_token and event.lease_until > clock_timestamp());
  return found;
end;
$$;

create function public.sbuild_finish_telegram_notification_event(p_event_id uuid, p_lease_token uuid)
returns boolean
language sql security definer set search_path = '' as $$
  select sbuild_private.settle_project_notification(p_event_id, p_lease_token, not exists (
    select 1 from sbuild_private.telegram_notification_deliveries delivery
    where delivery.event_id = p_event_id and delivery.state in ('pending', 'sending')
  ))
$$;

revoke execute on function public.sbuild_claim_telegram_notification_event(),
  public.sbuild_reserve_telegram_notification_delivery(uuid, uuid),
  public.sbuild_settle_telegram_notification_delivery(uuid, uuid, uuid, text, bigint),
  public.sbuild_finish_telegram_notification_event(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sbuild_claim_telegram_notification_event(),
  public.sbuild_reserve_telegram_notification_delivery(uuid, uuid),
  public.sbuild_settle_telegram_notification_delivery(uuid, uuid, uuid, text, bigint),
  public.sbuild_finish_telegram_notification_event(uuid, uuid) to service_role;
notify pgrst, 'reload schema';
commit;
