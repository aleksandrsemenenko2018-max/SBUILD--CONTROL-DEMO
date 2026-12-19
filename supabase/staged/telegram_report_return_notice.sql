-- Project only the event classification needed for a fixed Telegram notice.
begin;

create function public.sbuild_telegram_is_report_return(p_event_id uuid,p_lease_token uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from sbuild_private.project_notification_events event
    where event.id = p_event_id and event.lease_token = p_lease_token
      and event.state = 'leased' and event.lease_until > statement_timestamp()
      and event.entity_type = 'report' and event.payload_version = 1
      and event.payload->>'status' = 'returned'
  );
$$;

revoke execute on function public.sbuild_telegram_is_report_return(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.sbuild_telegram_is_report_return(uuid,uuid) to service_role;

notify pgrst, 'reload schema';
commit;
