-- Uses the disposable integrated production fixture with the request integrity rules.
begin;
insert into public.sbuild_projects (id,name) values
 ('00000000-0000-4000-8000-000000009801','Configured routing'),
 ('00000000-0000-4000-8000-000000009802','Manual routing');
insert into public.sbuild_zones (id,project_id,name) values
 ('00000000-0000-4000-8000-000000009803','00000000-0000-4000-8000-000000009801','Workshop'),
 ('00000000-0000-4000-8000-000000009804','00000000-0000-4000-8000-000000009802','Store');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009810','Owner','owner',true),
 ('00000000-0000-4000-8000-000000009811','Configured foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009812','Other foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009813','Requester','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009811'),
 ('00000000-0000-4000-8000-000000009802','00000000-0000-4000-8000-000000009812'),
 ('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009813');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009813',true);
insert into public.sbuild_material_requests
 (id,project_id,zone_id,status,requested_by,work_type,material_name,unit,quantity)
select id,'00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803',
 'requested',auth.uid(),'Private work','Private material','kg',2
from unnest(array['00000000-0000-4000-8000-000000009829'::uuid,'00000000-0000-4000-8000-000000009830'::uuid]) source(id);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
select public.sbuild_set_material_request_manager('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009811');
update public.sbuild_material_requests set status = 'approved' where id = '00000000-0000-4000-8000-000000009829';
update public.sbuild_material_requests set status = 'approved' where id = '00000000-0000-4000-8000-000000009829';
reset role;
update public.sbuild_material_request_assignments set manager_id = '00000000-0000-4000-8000-000000009810'
where request_id = '00000000-0000-4000-8000-000000009829';
update public.sbuild_material_request_assignments set manager_id = manager_id
where request_id = '00000000-0000-4000-8000-000000009829';

insert into sbuild_private.telegram_notification_bindings(user_id,private_chat_id,verified_at,enabled) values
 ('00000000-0000-4000-8000-000000009810','99101',clock_timestamp()-interval '1 day',true),
 ('00000000-0000-4000-8000-000000009811','99102',clock_timestamp()-interval '1 day',true);
do $$ begin
 assert not exists(
  select 1 from sbuild_private.project_notification_events event,
  lateral sbuild_private.telegram_notification_recipients(event.id) r
  where event.entity_type='material_request' and event.payload->>'event'='manager_assigned'
   and r.recipient_id='00000000-0000-4000-8000-000000009811'
 );
 assert exists(
  select 1 from sbuild_private.project_notification_events event,
  lateral sbuild_private.telegram_notification_recipients(event.id) r
  where event.entity_type='material_request' and event.payload->>'event'='manager_assigned'
   and r.recipient_id='00000000-0000-4000-8000-000000009810'
 );
end $$;

set local role authenticated;
update public.sbuild_material_requests set status = 'ordered' where id = '00000000-0000-4000-8000-000000009829';
update public.sbuild_material_requests set status = 'delivered' where id = '00000000-0000-4000-8000-000000009829';
update public.sbuild_material_requests set status = 'rejected' where id = '00000000-0000-4000-8000-000000009830';

reset role;
do $$
declare
  actual jsonb;
begin
  select jsonb_agg(jsonb_build_array(e.recipient_id,e.payload) order by e.entity_id,e.event_version) into actual
  from sbuild_private.project_notification_events e
  where e.entity_type = 'material_request' and e.audience = 'direct';
  assert actual = '[
    ["00000000-0000-4000-8000-000000009811",{"event":"manager_assigned","status":"approved"}],
    ["00000000-0000-4000-8000-000000009813",{"event":"status_changed","status":"approved"}],
    ["00000000-0000-4000-8000-000000009810",{"event":"manager_assigned","status":"approved"}],
    ["00000000-0000-4000-8000-000000009813",{"event":"status_changed","status":"ordered"}],
    ["00000000-0000-4000-8000-000000009813",{"event":"status_changed","status":"delivered"}],
    ["00000000-0000-4000-8000-000000009813",{"event":"status_changed","status":"rejected"}]
  ]'::jsonb;
end
$$;
rollback;
