begin;

insert into public.sbuild_work_assignments (id, project_id, status, assigned_to)
values ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000001',
        'assigned', '00000000-0000-4000-8000-000000000011');
update public.sbuild_work_assignments set status = 'in_progress' where id = '00000000-0000-4000-8000-000000000021';

insert into public.sbuild_work_reports (id, project_id, status, worker_id)
values ('00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000001',
        'submitted', '00000000-0000-4000-8000-000000000011');
update public.sbuild_work_reports set status = 'foreman_approved' where id = '00000000-0000-4000-8000-000000000022';
update public.sbuild_work_reports set status = 'owner_approved' where id = '00000000-0000-4000-8000-000000000022';
update public.sbuild_work_reports set status = 'owner_approved' where id = '00000000-0000-4000-8000-000000000022';

insert into public.sbuild_issues values (
 '00000000-0000-4000-8000-000000000023', '00000000-0000-4000-8000-000000000001',
 'open', null, 'Private problem text');
update public.sbuild_issues set assigned_to = '00000000-0000-4000-8000-000000000012'
where id = '00000000-0000-4000-8000-000000000023';
update public.sbuild_issues set assigned_to = '00000000-0000-4000-8000-000000000011'
where id = '00000000-0000-4000-8000-000000000023';
update public.sbuild_issues set description = 'Private edited text' where id = '00000000-0000-4000-8000-000000000023';

savepoint transient_change;
update public.sbuild_issues set status = 'closed' where id = '00000000-0000-4000-8000-000000000023';
rollback to transient_change;

do $$
begin
  if (select count(*) from sbuild_private.project_notification_events) <> 8
    or (select array_agg(event_version order by event_version) from sbuild_private.project_notification_events
      where entity_type = 'report') <> array[1,2,3]::bigint[] then
    raise exception 'An event was duplicated, lost, or survived its source rollback';
  end if;
  if not exists (select 1 from sbuild_private.project_notification_events
    where entity_type = 'report' and event_version = 2 and audience = 'owners' and recipient_id is null)
    or not exists (select 1 from sbuild_private.project_notification_events
    where entity_type = 'report' and event_version = 3 and audience = 'direct'
      and recipient_id = '00000000-0000-4000-8000-000000000011') then
    raise exception 'Approval routing does not match the intended audience';
  end if;
  if exists (select 1 from sbuild_private.project_notification_events
    where payload::text like '%Private%' or recipient_id = '00000000-0000-4000-8000-000000000012') then
    raise exception 'Private problem text or an unrelated user entered the outbox';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);
do $$
begin
  begin
    perform public.sbuild_enqueue_owner_daily_digest();
    raise exception 'Non-owner could enqueue an owner digest';
  exception when insufficient_privilege then null;
  end;
  begin
    perform sbuild_private.claim_project_notifications(10);
    raise exception 'User had service queue access';
  exception when insufficient_privilege then null;
  end;
  begin
    perform id from sbuild_private.project_notification_events limit 1;
    raise exception 'User read private queue rows';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000010', true);
do $$
declare
  digest_id uuid := public.sbuild_enqueue_owner_daily_digest();
begin
  if digest_id is null or public.sbuild_enqueue_owner_daily_digest() is distinct from digest_id then
    raise exception 'A daily digest was not idempotent';
  end if;
end;
$$;

reset role;
do $$
begin
  if not exists (select 1 from sbuild_private.project_notification_events event
    where entity_type = 'owner_digest' and entity_id = recipient_id
      and digest_day = timezone('Europe/Kyiv', clock_timestamp())::date
      and jsonb_array_length(event.payload->'projects') = 2
      and event.payload::text not like '%Outside scope%') then
    raise exception 'Digest did not use the owner-scoped snapshot';
  end if;
end;
$$;

set local role service_role;
create temp table notification_claims on commit drop as select * from sbuild_private.claim_project_notifications(100);
do $$
declare
  target record;
begin
  if (select count(*) from notification_claims) <> 9
    or exists (select 1 from sbuild_private.claim_project_notifications(100)) then
    raise exception 'Queue did not lease exactly the ready events';
  end if;
  select * into target from notification_claims where entity_type = 'owner_digest';
  if sbuild_private.settle_project_notification(target.event_id, gen_random_uuid(), true) then
    raise exception 'A different lease token settled an event';
  end if;
  if not sbuild_private.settle_project_notification(target.event_id, target.lease_token, false)
    or sbuild_private.settle_project_notification(target.event_id, target.lease_token, true)
    or exists (select 1 from sbuild_private.claim_project_notifications(100)) then
    raise exception 'A failed event did not wait before retry or reused the old lease';
  end if;
end;
$$;

reset role;
update sbuild_private.project_notification_events
  set available_at = clock_timestamp() - interval '1 minute' where entity_type = 'owner_digest';
update sbuild_private.project_notification_events
  set lease_until = clock_timestamp() - interval '1 minute', attempts = 8
  where entity_type = 'assignment' and event_version = 1;
set local role service_role;
do $$
declare
  target record;
begin
  select * into target from sbuild_private.claim_project_notifications(100) where entity_type = 'owner_digest';
  if not found or target.attempts <> 2 or target.payload_version <> 1
    or not sbuild_private.settle_project_notification(target.event_id, target.lease_token, true) then
    raise exception 'Backoff retry did not preserve the event and issue a fresh lease';
  end if;
end;
$$;
reset role;
do $$
begin
  if not exists (select 1 from sbuild_private.project_notification_events where entity_type = 'owner_digest' and state = 'completed')
    or not exists (select 1 from sbuild_private.project_notification_events
      where entity_type = 'assignment' and event_version = 1 and state = 'dead') then
    raise exception 'Completion and exhausted attempts were not persisted';
  end if;
end;
$$;
rollback;
