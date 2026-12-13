-- Rollback-only coverage in the integrated assignment, report and notification fixture.
begin;
insert into public.sbuild_projects(id,name) values
 ('00000000-0000-4000-8000-000000009751','Urgent work site'),
 ('00000000-0000-4000-8000-000000009752','Other work site');
insert into public.sbuild_zones(id,project_id,name) values
 ('00000000-0000-4000-8000-000000009753','00000000-0000-4000-8000-000000009751','Plant room'),
 ('00000000-0000-4000-8000-000000009754','00000000-0000-4000-8000-000000009752','Foreign room');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009761','Site foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009762','Assigned installer','worker',true),
 ('00000000-0000-4000-8000-000000009763','Other foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009751','00000000-0000-4000-8000-000000009761'),
 ('00000000-0000-4000-8000-000000009751','00000000-0000-4000-8000-000000009762'),
 ('00000000-0000-4000-8000-000000009752','00000000-0000-4000-8000-000000009763');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009761',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009751';
  zone constant uuid := '00000000-0000-4000-8000-000000009753';
  worker constant uuid := '00000000-0000-4000-8000-000000009762';
  urgent uuid;
begin
  insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text)
  values (pid,zone,worker,'Routine inspection','Follow the checklist');
  insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text,priority)
  values (pid,zone,worker,'Urgent repair','Perform the agreed corrective work','urgent') returning id into urgent;
  perform set_config('test.priority.urgent',urgent::text,true);
  assert exists (select 1 from public.sbuild_work_assignments where id = urgent and priority = 'urgent' and due_on is null);
  assert exists (select 1 from public.sbuild_work_assignments where title = 'Routine inspection' and priority = 'normal');
  begin
    insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text,priority)
    values (pid,zone,worker,'An invented priority','Follow the checklist','emergency');
    raise exception 'An unsupported priority was stored';
  exception when check_violation then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009763',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_work_assignments where id = current_setting('test.priority.urgent')::uuid);
  begin
    insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text,priority) values
    ('00000000-0000-4000-8000-000000009751','00000000-0000-4000-8000-000000009753',
      '00000000-0000-4000-8000-000000009762','Foreign urgent assignment','Follow the checklist','urgent');
    raise exception 'A different manager bypassed project scope with urgent priority';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009762',true);
do $$
declare
  urgent constant uuid := current_setting('test.priority.urgent')::uuid;
begin
  begin
    update public.sbuild_work_assignments set priority = 'normal' where id = urgent;
    raise exception 'The assignee could edit urgency';
  exception when insufficient_privilege then null; end;
  insert into public.sbuild_work_assignment_acknowledgements(assignment_id) values (urgent);
  update public.sbuild_work_assignments set status = 'in_progress' where id = urgent;
  insert into public.sbuild_work_reports(id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
  values ('00000000-0000-4000-8000-000000009771','00000000-0000-4000-8000-000000009751',
    '00000000-0000-4000-8000-000000009753',auth.uid(),'submitted','2026-01-06','Urgent repair completed',1,'шт',35,60);
  update public.sbuild_work_assignments set status = 'submitted',report_id = '00000000-0000-4000-8000-000000009771'
  where id = urgent;
  assert exists (select 1 from public.sbuild_work_assignments where id = urgent and priority = 'urgent' and status = 'submitted');
end;
$$;
reset role;
do $$
declare
  urgent constant uuid := current_setting('test.priority.urgent')::uuid;
begin
  assert exists (select 1 from sbuild_private.project_notification_events event
    where event.entity_id = urgent and event.recipient_id = '00000000-0000-4000-8000-000000009762'
      and event.entity_type = 'assignment' and event.audience = 'direct' and event.event_version = 1);
end;
$$;
rollback;
