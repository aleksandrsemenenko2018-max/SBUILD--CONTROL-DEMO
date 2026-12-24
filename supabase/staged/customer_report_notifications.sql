-- Apply after customer_snapshot_access.sql and material_request_notifications.sql.
-- The outbox carries only a fixed notice category, never report contents.
begin;

alter table sbuild_private.project_notification_events
  drop constraint project_notification_events_entity_type_check,
  add constraint project_notification_events_entity_type_check
    check (entity_type in ('assignment','report','problem','owner_digest','material_request','customer_report'));

create table sbuild_private.customer_report_notification_sources (
  source_id uuid primary key default pg_catalog.gen_random_uuid(),
  project_id uuid not null,
  week_start date not null,
  customer_id uuid not null,
  event_id uuid unique not null references sbuild_private.project_notification_events(id),
  unique (project_id, week_start, customer_id),
  foreign key (project_id, week_start, customer_id)
    references sbuild_private.customer_snapshot_access(project_id, week_start, customer_id)
);
alter table sbuild_private.customer_report_notification_sources enable row level security;
revoke all on sbuild_private.customer_report_notification_sources from public, anon, authenticated, service_role;

create function public.sbuild_queue_customer_report_notification(
  p_project_id uuid, p_week_start date, p_customer_id uuid, p_confirm boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  source uuid := pg_catalog.gen_random_uuid();
  queued uuid;
begin
  if p_confirm is distinct from true then raise invalid_parameter_value; end if;
  if sbuild_private.is_owner() is distinct from true
     or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  -- Serialize requests for exactly this share, and prevent a concurrent grant change
  -- from passing the queue-time check. Delivery checks the live state again.
  perform 1 from sbuild_private.customer_snapshot_access access
  join public.sbuild_profiles client on client.user_id = access.customer_id
  join public.sbuild_project_members member on member.project_id = access.project_id
    and member.user_id = client.user_id
  join sbuild_private.telegram_notification_bindings binding on binding.user_id = client.user_id
  where access.project_id = p_project_id and access.week_start = p_week_start and access.customer_id = p_customer_id
    and access.allowed and client.active and client.role = 'client' and binding.enabled
    and binding.verified_at <= pg_catalog.clock_timestamp()
  for update of access;
  if not found then raise insufficient_privilege; end if;

  select notice.event_id into queued
    from sbuild_private.customer_report_notification_sources notice
    where (notice.project_id, notice.week_start, notice.customer_id) = (p_project_id, p_week_start, p_customer_id);
  if found then return queued; end if;

  queued := sbuild_private.enqueue_project_notification(
    'customer_report', source, p_project_id, p_customer_id, 'direct', '{}'::jsonb
  );
  insert into sbuild_private.customer_report_notification_sources(source_id, project_id, week_start, customer_id, event_id)
    values (source, p_project_id, p_week_start, p_customer_id, queued);
  return queued;
end;
$$;
revoke execute on function public.sbuild_queue_customer_report_notification(uuid,date,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.sbuild_queue_customer_report_notification(uuid,date,uuid,boolean) to authenticated;

create or replace function sbuild_private.telegram_notification_recipients(eid uuid)
returns table (recipient_id uuid, chat_id text)
language sql stable security invoker set search_path = '' as $$
  select profile.user_id, binding.private_chat_id
  from sbuild_private.project_notification_events event
  join public.sbuild_profiles profile on profile.active
  join sbuild_private.telegram_notification_bindings binding on binding.user_id = profile.user_id and binding.enabled
  where event.id = eid and binding.verified_at <= event.created_at and (
    (event.entity_type = 'owner_digest' and profile.role = 'owner' and profile.user_id = event.recipient_id)
    or (event.project_id is not null and (
      (event.audience = 'direct' and profile.user_id = event.recipient_id and (
        profile.role = 'owner' or exists (
          select 1 from public.sbuild_project_members member
          where member.project_id = event.project_id and member.user_id = profile.user_id
        )
      ))
      or (event.audience = 'owners' and profile.role = 'owner')
      or (event.audience = 'project_managers' and (profile.role = 'owner' or (
        profile.role = 'foreman' and exists (
          select 1 from public.sbuild_project_members member
          where member.project_id = event.project_id and member.user_id = profile.user_id
        )
      )))
    ))
  ) and (
    event.entity_type <> 'material_request' or event.payload->>'event' is distinct from 'manager_assigned'
    or exists (
      select 1 from public.sbuild_material_request_assignments assignment
      join public.sbuild_material_requests request
        on request.id=assignment.request_id and request.project_id=assignment.project_id
      where (assignment.request_id,assignment.project_id,assignment.manager_id) =
        (event.entity_id,event.project_id,profile.user_id)
        and request.status in ('approved','ordered')
    )
  ) and (
    event.entity_type <> 'customer_report' or (
      profile.role = 'client' and exists (
        select 1 from sbuild_private.customer_report_notification_sources notice
        join sbuild_private.customer_snapshot_access access
          on (access.project_id, access.week_start, access.customer_id) =
            (notice.project_id, notice.week_start, notice.customer_id)
        where notice.source_id = event.entity_id and notice.event_id = event.id
          and notice.project_id = event.project_id and notice.customer_id = profile.user_id and access.allowed
      )
    )
  )
$$;

notify pgrst, 'reload schema';
commit;
