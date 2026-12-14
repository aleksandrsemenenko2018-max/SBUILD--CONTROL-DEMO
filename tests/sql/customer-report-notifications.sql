-- Uses the disposable delegated-payroll clone after customer_snapshot_access,
-- material_request_notifications and customer_report_notifications.
begin;
insert into public.sbuild_projects(id, name) values
 ('00000000-0000-4000-8000-000000009961','Private project'),
 ('00000000-0000-4000-8000-000000009962','Different project');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009970','Owner','owner',true),
 ('00000000-0000-4000-8000-000000009971','Customer','client',true),
 ('00000000-0000-4000-8000-000000009972','Unbound customer','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009961','00000000-0000-4000-8000-000000009971'),
 ('00000000-0000-4000-8000-000000009961','00000000-0000-4000-8000-000000009972');
insert into public.sbuild_client_report_snapshots(project_id,week_start,report) values
 ('00000000-0000-4000-8000-000000009961','2025-12-29','{"knownTotal":10000,"project":"Confidential report"}'),
 ('00000000-0000-4000-8000-000000009962','2025-12-29','{"knownTotal":30000}');
insert into sbuild_private.telegram_notification_bindings values
 ('00000000-0000-4000-8000-000000009971','99661',clock_timestamp()-interval '1 day',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009970',true);
select public.sbuild_set_customer_snapshot_access('00000000-0000-4000-8000-000000009961','2025-12-29',
 '00000000-0000-4000-8000-000000009971',true);
select public.sbuild_set_customer_snapshot_access('00000000-0000-4000-8000-000000009961','2025-12-29',
 '00000000-0000-4000-8000-000000009972',true);
do $$ declare
  project constant uuid := '00000000-0000-4000-8000-000000009961';
  client constant uuid := '00000000-0000-4000-8000-000000009971';
  week constant date := '2025-12-29';
  first_event uuid;
begin
  begin
    perform public.sbuild_queue_customer_report_notification(project,week,client,false);
    raise exception 'Notice queued without confirmation';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_queue_customer_report_notification(project,week,'00000000-0000-4000-8000-000000009972',true);
    raise exception 'Notice queued for unbound customer';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_queue_customer_report_notification('00000000-0000-4000-8000-000000009962',week,client,true);
    raise exception 'Notice queued for foreign unshared snapshot';
  exception when insufficient_privilege then null; end;
  first_event := public.sbuild_queue_customer_report_notification(project,week,client,true);
  assert first_event is not null;
  assert public.sbuild_queue_customer_report_notification(project,week,client,true)=first_event;
  perform set_config('test.customer_notice',first_event::text,true);

  perform set_config('request.jwt.claim.sub',client::text,true);
  begin
    perform public.sbuild_queue_customer_report_notification(project,week,client,true);
    raise exception 'Customer queued notice';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare event_id uuid := current_setting('test.customer_notice')::uuid; begin
  assert (select count(*) from sbuild_private.project_notification_events where entity_type='customer_report')=1;
  assert (select payload='{}'::jsonb and audience='direct' from sbuild_private.project_notification_events where id=event_id);
  assert (select chat_id from sbuild_private.telegram_notification_recipients(event_id))='99661';

  delete from public.sbuild_project_members where project_id='00000000-0000-4000-8000-000000009961'
    and user_id='00000000-0000-4000-8000-000000009971';
  assert not exists(select 1 from sbuild_private.telegram_notification_recipients(event_id));
  insert into public.sbuild_project_members values
    ('00000000-0000-4000-8000-000000009961','00000000-0000-4000-8000-000000009971');

  update sbuild_private.project_notification_events
    set available_at=clock_timestamp()-interval '1 day' where id=event_id;
end $$;
set local role service_role;
do $$ declare claimed record; begin
  select * into strict claimed from public.sbuild_claim_telegram_notification_event();
  assert claimed.event_id=current_setting('test.customer_notice')::uuid;
  assert claimed.entity_type='customer_report';
  perform set_config('test.customer_notice_lease',claimed.lease_token::text,true);
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009970',true);
select public.sbuild_set_customer_snapshot_access('00000000-0000-4000-8000-000000009961','2025-12-29',
 '00000000-0000-4000-8000-000000009971',false);
set local role service_role;
do $$ begin
  assert not exists(select 1 from public.sbuild_reserve_telegram_notification_delivery(
    current_setting('test.customer_notice')::uuid,current_setting('test.customer_notice_lease')::uuid));
end $$;
reset role;
do $$ begin
  assert (select state from sbuild_private.telegram_notification_deliveries
    where event_id=current_setting('test.customer_notice')::uuid)='skipped';
end $$;
rollback;
