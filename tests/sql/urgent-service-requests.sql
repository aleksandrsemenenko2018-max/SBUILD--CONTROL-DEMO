-- Isolated member-originated intake and recipient expansion. No external sends.
begin;
insert into public.sbuild_projects(id,name) values
 ('00000000-0000-4000-8000-000000009801','Service site'),
 ('00000000-0000-4000-8000-000000009802','Foreign service site'),
 ('00000000-0000-4000-8000-000000009803','Open project without service');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009811','Director','owner',true),
 ('00000000-0000-4000-8000-000000009812','Assigned worker','worker',true),
 ('00000000-0000-4000-8000-000000009813','Service foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009814','Foreign foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009815','Disabled foreman','foreman',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009812'),
 ('00000000-0000-4000-8000-000000009803','00000000-0000-4000-8000-000000009812'),
 ('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009813'),
 ('00000000-0000-4000-8000-000000009802','00000000-0000-4000-8000-000000009814'),
 ('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009815');
insert into sbuild_private.telegram_notification_bindings(user_id,private_chat_id,verified_at,enabled) values
 ('00000000-0000-4000-8000-000000009811','9811','2020-01-01',true),
 ('00000000-0000-4000-8000-000000009812','9812','2020-01-01',true),
 ('00000000-0000-4000-8000-000000009813','9813','2020-01-01',true),
 ('00000000-0000-4000-8000-000000009814','9814','2020-01-01',true),
 ('00000000-0000-4000-8000-000000009815','9815','2020-01-01',true);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
select public.sbuild_enable_service_project('00000000-0000-4000-8000-000000009801');
select public.sbuild_enable_service_project('00000000-0000-4000-8000-000000009802');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009812',true);
do $$
declare
  request constant uuid := '00000000-0000-4000-8000-000000009821';
  project constant uuid := '00000000-0000-4000-8000-000000009801';
begin
  begin
    perform public.sbuild_submit_urgent_service_request(request,'00000000-0000-4000-8000-000000009802',
      'Foreign request','Foreign project details');
    raise exception 'An internal participant submitted a request to an unrelated service project';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_submit_urgent_service_request(request,'00000000-0000-4000-8000-000000009803',
      'No service yet','Service opt-in required');
    raise exception 'A regular project accepted an urgent service request';
  exception when check_violation then null; end;
  assert public.sbuild_submit_urgent_service_request(request,project,'  Broken valve  ',' Location and site detail ') = request;
  assert public.sbuild_submit_urgent_service_request(request,project,'Broken valve','Location and site detail') = request;
  begin
    perform public.sbuild_submit_urgent_service_request(request,project,'Changed request','Changed details');
    raise exception 'A retry changed the request body';
  exception when unique_violation then null; end;
end;
$$;

reset role;
do $$
declare
  request constant uuid := '00000000-0000-4000-8000-000000009821';
  project constant uuid := '00000000-0000-4000-8000-000000009801';
  event_id uuid;
begin
  assert exists (select 1 from public.sbuild_issues issue
    where issue.id = request and issue.project_id = project and issue.reported_by = '00000000-0000-4000-8000-000000009812'
      and issue.title = 'Broken valve' and issue.description = 'Location and site detail'
      and issue.category = 'problem' and issue.priority = 'urgent' and issue.status = 'open' and issue.assigned_to is null);
  select event.id into strict event_id from sbuild_private.project_notification_events event
  where event.entity_type = 'problem' and event.entity_id = request and event.project_id = project
    and event.audience = 'project_managers' and event.recipient_id is null and event.event_version = 1
    and event.payload = '{"previous_status":null,"status":"open"}';
  assert (select count(*) from sbuild_private.project_notification_events where entity_id = request) = 1;
  assert (select array_agg(recipient_id order by recipient_id) from sbuild_private.telegram_notification_recipients(event_id))
    = array['00000000-0000-4000-8000-000000009811','00000000-0000-4000-8000-000000009813']::uuid[];
end;
$$;
rollback;
