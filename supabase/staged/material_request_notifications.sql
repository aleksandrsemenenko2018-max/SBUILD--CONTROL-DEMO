begin;

alter table sbuild_private.project_notification_events
  drop constraint project_notification_events_entity_type_check,
  add constraint project_notification_events_entity_type_check
    check (entity_type in ('assignment','report','problem','owner_digest','material_request'));

create function sbuild_private.queue_material_request_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('approved','ordered','delivered','rejected')
    and exists (
      select 1 from public.sbuild_profiles profile where profile.user_id = new.requested_by and profile.active
        and (profile.role = 'owner' or exists (
          select 1 from public.sbuild_project_members member
          where (member.project_id,member.user_id) = (new.project_id,new.requested_by)
        ))
    ) then
    perform sbuild_private.enqueue_project_notification(
      'material_request',new.id,new.project_id,new.requested_by,'direct',
      jsonb_build_object('event','status_changed','status',new.status)
    );
  end if;
  return new;
end
$$;

create function sbuild_private.queue_material_request_manager()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  request record;
begin
  if tg_op = 'UPDATE' and new.manager_id is not distinct from old.manager_id then return new; end if;
  select r.requested_by,r.status into request from public.sbuild_material_requests r
  where (r.id,r.project_id) = (new.request_id,new.project_id)
    and r.status in ('approved','ordered');
  if found and (tg_op = 'UPDATE' or new.manager_id is distinct from request.requested_by)
    and sbuild_private.material_route_manager_eligible(new.project_id,new.manager_id) then
    perform sbuild_private.enqueue_project_notification(
      'material_request',new.request_id,new.project_id,new.manager_id,'direct',
      jsonb_build_object('event','manager_assigned','status',request.status)
    );
  end if;
  return new;
end
$$;
revoke execute on function sbuild_private.queue_material_request_status(),
  sbuild_private.queue_material_request_manager() from public,anon,authenticated,service_role;

create trigger queue_material_request_status after update of status on public.sbuild_material_requests
  for each row execute function sbuild_private.queue_material_request_status();
create trigger queue_material_request_manager after insert or update of manager_id on public.sbuild_material_request_assignments
  for each row execute function sbuild_private.queue_material_request_manager();

-- A delayed send must still target the current procurement manager.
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
  )
$$;

commit;
