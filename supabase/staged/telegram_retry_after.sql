-- Apply after telegram_notification_delivery.sql and before updating its worker.
begin;

create function public.sbuild_defer_telegram_notification(
  p_event_id uuid, p_recipient_id uuid, p_lease_token uuid, p_wait_seconds integer
)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_wait_seconds is null or p_wait_seconds < 1 then
    raise invalid_parameter_value using message = 'A positive Telegram retry delay is required';
  end if;

  -- Hold the event row before changing the delivery and releasing its lease.
  perform 1 from sbuild_private.project_notification_events event
  where event.id = p_event_id and event.state = 'leased'
    and event.lease_token = p_lease_token and event.lease_until > clock_timestamp()
  for update;
  if not found then return false; end if;

  if not public.sbuild_settle_telegram_notification_delivery(
    p_event_id, p_recipient_id, p_lease_token, 'retry'
  ) then return false; end if;

  if not public.sbuild_finish_telegram_notification_event(p_event_id, p_lease_token) then
    raise serialization_failure using message = 'Telegram notification lease expired';
  end if;

  update sbuild_private.project_notification_events event
  set available_at = greatest(event.available_at, clock_timestamp() + make_interval(secs => p_wait_seconds))
  where event.id = p_event_id and event.state = 'ready';
  return true;
end;
$$;

revoke execute on function public.sbuild_defer_telegram_notification(uuid, uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.sbuild_defer_telegram_notification(uuid, uuid, uuid, integer) to service_role;
notify pgrst, 'reload schema';
commit;
