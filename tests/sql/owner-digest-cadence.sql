begin;
insert into sbuild_private.telegram_notification_bindings(user_id,private_chat_id,verified_at,enabled)
values ('00000000-0000-4000-8000-000000000010','1010',clock_timestamp(),true);
insert into sbuild_private.owner_digest_schedule(owner_id,local_hour)
values ('00000000-0000-4000-8000-000000000010',9);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$ begin
 assert (select interval_days from public.sbuild_get_owner_digest_preferences_v2())=1;
 assert (select interval_days from public.sbuild_set_owner_digest_preferences_v2(9,3))=3;
 perform public.sbuild_set_owner_digest_preference(10);
 assert (select interval_days from public.sbuild_get_owner_digest_preferences_v2())=3;
 begin
   perform public.sbuild_set_owner_digest_preferences_v2(9,4);
   raise exception 'Unsupported cadence accepted';
 exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$ begin
 begin
   perform public.sbuild_set_owner_digest_preferences_v2(9,1);
   raise exception 'Nonowner updated a cadence';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 assert sbuild_private.enqueue_scheduled_owner_digests('2026-10-24 06:59Z')=0;
 assert sbuild_private.enqueue_scheduled_owner_digests('2026-10-24 07:00Z')=1;
 assert sbuild_private.enqueue_scheduled_owner_digests('2026-10-24 08:00Z')=0;
 assert sbuild_private.enqueue_scheduled_owner_digests('2026-10-25 08:00Z')=0;
 assert sbuild_private.enqueue_scheduled_owner_digests('2026-10-26 08:00Z')=0;
 assert sbuild_private.enqueue_scheduled_owner_digests('2026-10-27 07:59Z')=0;
 assert sbuild_private.enqueue_scheduled_owner_digests('2026-10-27 08:00Z')=1;
 assert (select count(*) from sbuild_private.project_notification_events where entity_type='owner_digest')=2;
end $$;
rollback;
