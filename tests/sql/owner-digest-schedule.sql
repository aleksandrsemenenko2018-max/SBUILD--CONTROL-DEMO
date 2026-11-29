begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000013','owner',false),
 ('00000000-0000-4000-8000-000000000014','owner',true),
 ('00000000-0000-4000-8000-000000000015','owner',true);
insert into sbuild_private.telegram_notification_bindings (user_id, private_chat_id, verified_at, enabled)
values
 ('00000000-0000-4000-8000-000000000010','1010',clock_timestamp(),true),
 ('00000000-0000-4000-8000-000000000011','1011',clock_timestamp(),true),
 ('00000000-0000-4000-8000-000000000013','1013',clock_timestamp(),true),
 ('00000000-0000-4000-8000-000000000014','1014',clock_timestamp(),false),
 ('00000000-0000-4000-8000-000000000015','1015',clock_timestamp(),true);
insert into sbuild_private.owner_digest_schedule values
 ('00000000-0000-4000-8000-000000000010',9),
 ('00000000-0000-4000-8000-000000000011',9),
 ('00000000-0000-4000-8000-000000000013',9),
 ('00000000-0000-4000-8000-000000000014',9);

do $$
begin
  if has_function_privilege('authenticated', 'sbuild_private.enqueue_scheduled_owner_digests(timestamptz)', 'execute')
    or has_function_privilege('service_role', 'sbuild_private.enqueue_scheduled_owner_digests(timestamptz)', 'execute')
    or has_table_privilege('authenticated', 'sbuild_private.owner_digest_schedule', 'insert') then
    raise exception 'Schedule mutation must stay with the database administrator';
  end if;
  if sbuild_private.enqueue_scheduled_owner_digests('2026-07-15 05:59:00Z') <> 0
    or sbuild_private.enqueue_scheduled_owner_digests('2026-07-15 06:00:00Z') <> 1
    or sbuild_private.enqueue_scheduled_owner_digests('2026-07-15 07:00:00Z') <> 0
    or sbuild_private.enqueue_scheduled_owner_digests('2026-12-15 06:59:00Z') <> 0
    or sbuild_private.enqueue_scheduled_owner_digests('2026-12-15 07:00:00Z') <> 1 then
    raise exception 'Run once each Kyiv date at the configured local hour in winter and summer';
  end if;
end;
$$;
do $$
begin
  if (select count(*) from sbuild_private.project_notification_events) <> 2
    or exists (
      select 1 from sbuild_private.project_notification_events
      where recipient_id is distinct from '00000000-0000-4000-8000-000000000010'::uuid
        or payload <> '{"summary_in_app":true}'::jsonb or project_id is not null
    ) then
    raise exception 'Schedule disclosed project details or enqueued for an ineligible recipient';
  end if;
end;
$$;
rollback;
