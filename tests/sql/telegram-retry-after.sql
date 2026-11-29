begin;
insert into sbuild_private.telegram_notification_bindings (user_id, private_chat_id, verified_at, enabled)
values ('00000000-0000-4000-8000-000000000011','1011',clock_timestamp(),true);
select sbuild_private.enqueue_project_notification(
  'assignment', '90000000-0000-4000-8000-000000000019', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000011', 'direct', '{}'::jsonb
);
create temporary table retry_claim as select * from public.sbuild_claim_telegram_notification_event();
grant select on retry_claim to service_role;

set local role service_role;
do $$
declare
  claim record;
  recipient record;
begin
  select * into strict claim from retry_claim;
  select * into strict recipient from public.sbuild_reserve_telegram_notification_delivery(claim.event_id, claim.lease_token);
  if public.sbuild_defer_telegram_notification(claim.event_id, recipient.recipient_id, gen_random_uuid(), 720) then
    raise exception 'A mismatched lease deferred delivery';
  end if;
  if not public.sbuild_defer_telegram_notification(claim.event_id, recipient.recipient_id, claim.lease_token, 720) then
    raise exception 'A valid Telegram retry could not defer delivery';
  end if;
  if exists (select 1 from public.sbuild_claim_telegram_notification_event()) then
    raise exception 'Claim skipped the Telegram retry delay';
  end if;
end;
$$;
reset role;

do $$
begin
  if not exists (
    select 1 from sbuild_private.project_notification_events event
    join retry_claim claim on claim.event_id = event.id
    join sbuild_private.telegram_notification_deliveries delivery on delivery.event_id = event.id
    where event.state = 'ready' and event.lease_token is null
      and event.available_at >= statement_timestamp() + interval '11 minutes'
      and delivery.state = 'pending' and delivery.reservation is null
  ) then raise exception 'Retry delay or reservation release was not persisted'; end if;
end;
$$;
rollback;
