begin;
insert into sbuild_private.telegram_notification_bindings (user_id, private_chat_id, verified_at, enabled)
values
 ('00000000-0000-4000-8000-000000000010','1010',clock_timestamp(),true),
 ('00000000-0000-4000-8000-000000000011','1011',clock_timestamp(),true),
 ('00000000-0000-4000-8000-000000000012','1012',clock_timestamp(),true);

do $$
begin
  if has_function_privilege('authenticated', 'public.sbuild_claim_telegram_notification_event()', 'execute')
    or has_table_privilege('service_role', 'sbuild_private.telegram_notification_bindings', 'select') then
    raise exception 'A client can claim or inspect private addresses';
  end if;
end;
$$;

select sbuild_private.enqueue_project_notification(
  'assignment', '90000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000011', 'direct', '{}'::jsonb
);
create temporary table first_notification_claim as select * from public.sbuild_claim_telegram_notification_event();
grant select on first_notification_claim to service_role;

set local role service_role;
do $$
declare
  event record;
  target record;
begin
  select * into strict event from first_notification_claim;
  begin
    perform public.sbuild_reserve_telegram_notification_delivery(event.event_id, gen_random_uuid());
    raise exception 'Incorrect lease reserved the delivery';
  exception when insufficient_privilege then null;
  end;
  select * into strict target from public.sbuild_reserve_telegram_notification_delivery(event.event_id, event.lease_token);
  if target.chat_id <> '1011' or exists (
    select 1 from public.sbuild_reserve_telegram_notification_delivery(event.event_id, event.lease_token)
  ) then raise exception 'Unexpected chat or duplicate reservation'; end if;
end;
$$;
reset role;

update sbuild_private.project_notification_events set lease_until = clock_timestamp() - interval '1 second'
where id = (select event_id from first_notification_claim);
set local role service_role;
do $$
declare
  event record;
begin
  select * into strict event from public.sbuild_claim_telegram_notification_event();
  if exists (select 1 from public.sbuild_reserve_telegram_notification_delivery(event.event_id, event.lease_token))
    or not public.sbuild_finish_telegram_notification_event(event.event_id, event.lease_token) then
    raise exception 'Expired reservation was retried or prevented finalization';
  end if;
end;
$$;
reset role;
do $$
begin
  if (select state from sbuild_private.telegram_notification_deliveries) <> 'uncertain' then
    raise exception 'Expired sending reservation was not flagged for review';
  end if;
end;
$$;

select sbuild_private.enqueue_project_notification(
  'assignment', '90000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000011', 'direct', '{}'::jsonb
);
create temporary table second_notification_claim as select * from public.sbuild_claim_telegram_notification_event();
update sbuild_private.telegram_notification_bindings set enabled = false where private_chat_id = '1011';

do $$
declare
  event record;
begin
  select * into strict event from second_notification_claim;
  if exists (select 1 from public.sbuild_reserve_telegram_notification_delivery(event.event_id, event.lease_token)) then
    raise exception 'Revoked consent still allowed a reservation';
  end if;
  if (select delivery.state from sbuild_private.telegram_notification_deliveries delivery
      where delivery.event_id = event.event_id) is distinct from 'skipped' then
    raise exception 'Revoking consent did not mark the pending delivery as skipped';
  end if;
  if not public.sbuild_finish_telegram_notification_event(event.event_id, event.lease_token) then
    raise exception 'Event with a revoked delivery could not finalize';
  end if;
end;
$$;
-- A newly verified chat cannot receive an event queued for the previous chat.
update sbuild_private.telegram_notification_bindings
set private_chat_id = '3011', verified_at = clock_timestamp(), enabled = true
where private_chat_id = '1011';
do $$
begin
  if exists (
    select 1 from second_notification_claim claim
    cross join lateral sbuild_private.telegram_notification_recipients(claim.event_id)
  ) then
    raise exception 'Rebinding exposed an event created before chat verification';
  end if;
end;
$$;
rollback;
