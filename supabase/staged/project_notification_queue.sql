-- Apply after work_assignments.sql and owner_daily_summary.sql. No network consumers are activated.
begin;

create table sbuild_private.project_notification_events (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('assignment', 'report', 'problem', 'owner_digest')),
  entity_id uuid not null,
  event_version bigint not null check (event_version > 0),
  payload_version smallint not null default 1,
  project_id uuid,
  recipient_id uuid,
  audience text not null check (audience in ('direct', 'project_managers', 'owners')),
  digest_day date,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default clock_timestamp(),
  state text not null default 'ready' check (state in ('ready', 'leased', 'completed', 'dead')),
  available_at timestamptz not null default clock_timestamp(),
  attempts smallint not null default 0 check (attempts between 0 and 8),
  lease_token uuid,
  lease_until timestamptz,
  unique (entity_type, entity_id, event_version),
  check ((audience = 'direct') = (recipient_id is not null)),
  check ((entity_type = 'owner_digest') = (digest_day is not null)),
  check ((entity_type = 'owner_digest') = (project_id is null)),
  check ((state = 'leased') = (lease_token is not null and lease_until is not null))
);

create unique index project_notification_digest_once
  on sbuild_private.project_notification_events (entity_id, digest_day) where entity_type = 'owner_digest';
create index project_notification_ready
  on sbuild_private.project_notification_events (available_at, id) where state = 'ready';
create index project_notification_leased
  on sbuild_private.project_notification_events (lease_until, id) where state = 'leased';

alter table sbuild_private.project_notification_events enable row level security;
revoke all on sbuild_private.project_notification_events from public, anon, authenticated, service_role;

create function sbuild_private.enqueue_project_notification(
  source_type text, source_id uuid, pid uuid, receiver uuid, target_audience text, body jsonb, day date default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  queued_id uuid;
  next_version bigint;
begin
  -- Serialize version assignment for each source, including concurrent digest requests.
  perform pg_advisory_xact_lock(hashtextextended('sbuild-notification:' || source_type || ':' || source_id, 0));
  if day is not null then
    select event.id into queued_id from sbuild_private.project_notification_events event
    where event.entity_type = source_type and event.entity_id = source_id and event.digest_day = day;
    if found then return queued_id; end if;
  end if;
  select coalesce(max(event.event_version), 0) + 1 into next_version
  from sbuild_private.project_notification_events event
  where event.entity_type = source_type and event.entity_id = source_id;
  insert into sbuild_private.project_notification_events (
    entity_type, entity_id, event_version, project_id, recipient_id, audience, payload, digest_day
  ) values (source_type, source_id, next_version, pid, receiver, target_audience, body, day)
  returning id into queued_id;
  return queued_id;
end;
$$;
revoke execute on function sbuild_private.enqueue_project_notification(text, uuid, uuid, uuid, text, jsonb, date)
  from public, anon, authenticated, service_role;

create function sbuild_private.queue_project_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  source_type text;
  receiver uuid;
  audience text := 'project_managers';
  previous_status text;
  previous_assignee uuid;
begin
  if tg_op = 'UPDATE' then previous_status := old.status; end if;
  case tg_table_name
    when 'sbuild_work_assignments' then
      source_type := 'assignment';
      receiver := new.assigned_to;
      if tg_op = 'UPDATE' then previous_assignee := old.assigned_to; end if;
    when 'sbuild_work_reports' then
      source_type := 'report';
      if new.status = 'foreman_approved' then
        audience := 'owners';
      elsif new.status in ('owner_approved', 'returned') then
        receiver := new.worker_id;
      elsif new.status <> 'submitted' then
        return new;
      end if;
    when 'sbuild_issues' then
      source_type := 'problem';
      receiver := new.assigned_to;
      if tg_op = 'UPDATE' then previous_assignee := old.assigned_to; end if;
    else raise invalid_parameter_value using message = 'Unsupported notification source';
  end case;
  if tg_op = 'UPDATE' and new.status is not distinct from previous_status
      and (source_type = 'report' or receiver is not distinct from previous_assignee) then
    return new;
  end if;

  if receiver is not null then
    if exists (
      select 1 from public.sbuild_profiles profile where profile.user_id = receiver and profile.active
        and (profile.role = 'owner' or exists (
          select 1 from public.sbuild_project_members member
          where member.user_id = receiver and member.project_id = new.project_id
        ))
    ) then
      audience := 'direct';
    else
      receiver := null;
    end if;
  end if;
  perform sbuild_private.enqueue_project_notification(
    source_type, new.id, new.project_id, receiver, audience,
    jsonb_build_object('previous_status', previous_status, 'status', new.status)
  );
  return new;
end;
$$;
revoke execute on function sbuild_private.queue_project_notification() from public, anon, authenticated, service_role;

create trigger queue_assignment_notification after insert or update of status, assigned_to on public.sbuild_work_assignments
  for each row execute function sbuild_private.queue_project_notification();
create trigger queue_report_notification after insert or update of status on public.sbuild_work_reports
  for each row execute function sbuild_private.queue_project_notification();
create trigger queue_problem_notification after insert or update of status, assigned_to on public.sbuild_issues
  for each row execute function sbuild_private.queue_project_notification();

create function sbuild_private.enqueue_owner_daily_digest()
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := (select auth.uid());
  day date := timezone('Europe/Kyiv', clock_timestamp())::date;
  summary jsonb;
begin
  if owner_id is null or not coalesce((select sbuild_private.is_owner()), false) then
    raise insufficient_privilege using message = 'Only an active owner can enqueue the daily digest';
  end if;
  select coalesce(jsonb_agg(to_jsonb(row) order by row.project_name, row.project_id), '[]'::jsonb) into summary
  from public.sbuild_owner_daily_summary(day, null) row;
  return sbuild_private.enqueue_project_notification(
    'owner_digest', owner_id, null, owner_id, 'direct', jsonb_build_object('projects', summary), day
  );
end;
$$;
revoke execute on function sbuild_private.enqueue_owner_daily_digest() from public, anon, service_role;
grant execute on function sbuild_private.enqueue_owner_daily_digest() to authenticated;
create function public.sbuild_enqueue_owner_daily_digest()
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.enqueue_owner_daily_digest()
$$;
revoke execute on function public.sbuild_enqueue_owner_daily_digest() from public, anon, service_role;
grant execute on function public.sbuild_enqueue_owner_daily_digest() to authenticated;

grant usage on schema sbuild_private to service_role;

create function sbuild_private.claim_project_notifications(batch_size integer default 20)
returns table (
  event_id uuid, entity_type text, entity_id uuid, event_version bigint, payload_version smallint,
  project_id uuid, recipient_id uuid, audience text, digest_day date, payload jsonb,
  lease_token uuid, lease_until timestamptz, attempts smallint
)
language plpgsql security definer set search_path = '' as $$
declare
  now_at timestamptz := clock_timestamp();
begin
  if batch_size is null or batch_size not between 1 and 100 then
    raise invalid_parameter_value using message = 'Batch size must be between 1 and 100';
  end if;
  -- Final attempts whose owners disappeared must also leave the active queue.
  update sbuild_private.project_notification_events event
  set state = 'dead', lease_token = null, lease_until = null
  where event.state = 'leased' and event.attempts = 8 and event.lease_until <= now_at;
  return query
  with candidates as (
    select event.id from sbuild_private.project_notification_events event
    where event.attempts < 8 and (
      (event.state = 'ready' and event.available_at <= now_at)
      or (event.state = 'leased' and event.lease_until <= now_at)
    )
    order by event.available_at, event.id
    for update skip locked
    limit batch_size
  )
  update sbuild_private.project_notification_events event
  set state = 'leased', attempts = event.attempts + 1, lease_token = gen_random_uuid(),
    lease_until = now_at + interval '5 minutes'
  from candidates where event.id = candidates.id
  returning event.id, event.entity_type, event.entity_id, event.event_version, event.payload_version,
    event.project_id, event.recipient_id, event.audience, event.digest_day, event.payload,
    event.lease_token, event.lease_until, event.attempts;
end;
$$;
revoke execute on function sbuild_private.claim_project_notifications(integer) from public, anon, authenticated;
grant execute on function sbuild_private.claim_project_notifications(integer) to service_role;

create function sbuild_private.settle_project_notification(event_id uuid, token uuid, succeeded boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  now_at timestamptz := clock_timestamp();
begin
  if succeeded is null then return false; end if;
  update sbuild_private.project_notification_events event
  set state = case when succeeded then 'completed' when event.attempts >= 8 then 'dead' else 'ready' end,
    available_at = case when succeeded then event.available_at
      else now_at + make_interval(secs => least(3600, 30 * power(2, event.attempts - 1))::double precision) end,
    lease_token = null, lease_until = null
  where event.id = event_id and event.lease_token = token and event.state = 'leased' and now_at < event.lease_until;
  return found;
end;
$$;
revoke execute on function sbuild_private.settle_project_notification(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function sbuild_private.settle_project_notification(uuid, uuid, boolean) to service_role;

notify pgrst, 'reload schema';
commit;
