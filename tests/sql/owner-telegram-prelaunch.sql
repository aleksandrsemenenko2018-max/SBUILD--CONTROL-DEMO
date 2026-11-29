-- Exercise the full owner consent / schedule / worker boundary on disposable PostgreSQL.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000010', true);
do $$
declare
  challenge text;
begin
  begin
    perform public.sbuild_set_owner_digest_preference(9);
    raise exception 'Scheduling before verified chat consent was possible';
  exception when object_not_in_prerequisite_state then null;
  end;
  select code into strict challenge from public.sbuild_begin_owner_telegram_link();
  perform set_config('test.telegram_prelaunch.code', challenge, true);
end;
$$;

set local role service_role;
do $$ begin
  if not public.sbuild_redeem_owner_telegram_link(current_setting('test.telegram_prelaunch.code'), '10001') then
    raise exception 'The service worker could not redeem the owner challenge';
  end if;
end $$;
set local role authenticated;
select * from public.sbuild_set_owner_digest_preference(9);
reset role;
do $$ begin
  if sbuild_private.enqueue_scheduled_owner_digests('2025-07-01 05:59:00Z') <> 0 then
    raise exception 'A linked owner was enqueued before the Kyiv hour';
  end if;
  if sbuild_private.enqueue_scheduled_owner_digests('2025-07-01 06:00:00Z') <> 1 then
    raise exception 'A linked opted-in owner was not enqueued';
  end if;
  if sbuild_private.enqueue_scheduled_owner_digests('2025-07-01 07:00:00Z') <> 0 then
    raise exception 'Retry created a duplicate digest';
  end if;
end $$;

set local role service_role;
do $$
declare
  event record;
  target record;
begin
  select * into strict event from public.sbuild_claim_telegram_notification_event();
  select * into strict target from public.sbuild_reserve_telegram_notification_delivery(event.event_id, event.lease_token);
  if event.entity_type <> 'owner_digest' or event.payload_version <> 1 or target.chat_id <> '10001'
    or target.recipient_id is distinct from current_setting('request.jwt.claim.sub')::uuid then
    raise exception 'The opted-in event did not reach the verified private route';
  end if;
  -- A synthetic provider acknowledgement, with no network request.
  if public.sbuild_settle_telegram_notification_delivery(event.event_id, target.recipient_id, event.lease_token, 'sent', 501) is distinct from true then
    raise exception 'Worker could not commit a verified delivery';
  end if;
  if public.sbuild_finish_telegram_notification_event(event.event_id, event.lease_token) is distinct from true then
    raise exception 'Worker could not finish the settled event';
  end if;
end;
$$;

reset role;
do $$ begin
  if sbuild_private.enqueue_scheduled_owner_digests('2025-07-02 06:00:00Z') <> 1 then
    raise exception 'The next day did not create its own digest';
  end if;
end $$;
set local role service_role;
do $$
declare
  claimed record;
begin
  select * into strict claimed from public.sbuild_claim_telegram_notification_event();
  perform set_config('test.telegram_prelaunch.event', claimed.event_id::text, true);
  perform set_config('test.telegram_prelaunch.lease', claimed.lease_token::text, true);
end;
$$;

set local role authenticated;
do $$
declare
  challenge text;
begin
  if not public.sbuild_disconnect_owner_telegram() then
    raise exception 'Owner could not revoke the existing Telegram binding';
  end if;
  select code into strict challenge from public.sbuild_begin_owner_telegram_link();
  perform set_config('test.telegram_prelaunch.code', challenge, true);
end;
$$;
set local role service_role;
do $$ begin
  if not public.sbuild_redeem_owner_telegram_link(current_setting('test.telegram_prelaunch.code'), '10002') then
    raise exception 'Owner could not verify a different account after revocation';
  end if;
end $$;

reset role;
do $$ begin
  if sbuild_private.enqueue_scheduled_owner_digests('2025-07-03 06:00:00Z') <> 0 then
    raise exception 'Re-linking reinstated the old schedule without fresh consent';
  end if;
end $$;
set local role service_role;
do $$
declare
  old_event uuid := current_setting('test.telegram_prelaunch.event')::uuid;
  old_lease uuid := current_setting('test.telegram_prelaunch.lease')::uuid;
begin
  if exists (select 1 from public.sbuild_reserve_telegram_notification_delivery(old_event, old_lease)) then
    raise exception 'A pre-revocation lease could send to the replacement chat';
  end if;
  if not public.sbuild_finish_telegram_notification_event(old_event, old_lease) then
    raise exception 'The stopped event could not finish';
  end if;
end;
$$;

set local role authenticated;
select * from public.sbuild_set_owner_digest_preference(9);
reset role;
do $$ begin
  if sbuild_private.enqueue_scheduled_owner_digests('2025-07-03 06:00:00Z') <> 1 then
    raise exception 'Fresh consent did not enable a new event';
  end if;
end $$;
set local role service_role;
do $$
declare
  event record;
  target record;
begin
  select * into strict event from public.sbuild_claim_telegram_notification_event();
  select * into strict target from public.sbuild_reserve_telegram_notification_delivery(event.event_id, event.lease_token);
  if target.chat_id <> '10002' then
    raise exception 'A fresh event was not scoped to the replacement private chat';
  end if;
end;
$$;

reset role;
do $$ begin
  if (select count(*) from sbuild_private.project_notification_events where entity_type = 'owner_digest') <> 3
    or exists (select 1 from sbuild_private.project_notification_events where entity_type = 'owner_digest'
      and payload is distinct from '{"summary_in_app":true}'::jsonb)
    or (select count(*) from sbuild_private.telegram_notification_deliveries where state = 'sent' and telegram_message_id = 501) <> 1
    or not exists (select 1 from sbuild_private.telegram_notification_deliveries
      where event_id = current_setting('test.telegram_prelaunch.event')::uuid
        and state = 'skipped' and telegram_message_id is null) then
    raise exception 'The once-only delivery, revocation or private payload changed';
  end if;
end $$;
rollback;
