begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$ begin
  begin
    perform public.sbuild_claim_telegram_notification_event();
    raise exception 'Authenticated client ran the service-only queue';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role service_role;
select pg_sleep(greatest(0, extract(epoch from (:'start_at'::timestamptz - clock_timestamp()))::double precision));
do $$
declare
  event record;
  target record;
begin
  for i in 1..8 loop
    select * into event from public.sbuild_claim_telegram_notification_event();
    exit when not found;
    select * into strict target from public.sbuild_reserve_telegram_notification_delivery(event.event_id,event.lease_token);
    if target.chat_id is distinct from '10001'
      or target.recipient_id is distinct from '00000000-0000-4000-8000-000000000011'::uuid then
      raise exception 'Unexpected synthetic chat or recipient';
    end if;
    -- Record a fake acknowledgement without calling a provider.
    if public.sbuild_settle_telegram_notification_delivery(
      event.event_id,target.recipient_id,event.lease_token,'sent',pg_backend_pid()::bigint * 100 + i
    ) is distinct from true then
      raise exception 'Worker failed to settle its sole reservation';
    end if;
    if public.sbuild_finish_telegram_notification_event(event.event_id,event.lease_token) is distinct from true then
      raise exception 'Worker failed to complete its event';
    end if;
  end loop;
end;
$$;
commit;
