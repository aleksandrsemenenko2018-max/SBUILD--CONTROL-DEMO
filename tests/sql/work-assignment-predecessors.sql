-- Run on the disposable production clone; these synthetic tasks never leave this transaction.
begin;
insert into public.sbuild_projects(id,name) values
 ('00000000-0000-4000-8000-000000009601','Layer test site'),
 ('00000000-0000-4000-8000-000000009602','Different site');
insert into public.sbuild_zones(id,project_id,name) values
 ('00000000-0000-4000-8000-000000009603','00000000-0000-4000-8000-000000009601','Wall'),
 ('00000000-0000-4000-8000-000000009604','00000000-0000-4000-8000-000000009601','Different wall'),
 ('00000000-0000-4000-8000-000000009605','00000000-0000-4000-8000-000000009602','Foreign wall');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009610','Director','owner',true),
 ('00000000-0000-4000-8000-000000009611','First installer','worker',true),
 ('00000000-0000-4000-8000-000000009612','Second installer','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009601','00000000-0000-4000-8000-000000009611'),
 ('00000000-0000-4000-8000-000000009601','00000000-0000-4000-8000-000000009612'),
 ('00000000-0000-4000-8000-000000009602','00000000-0000-4000-8000-000000009612');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009610',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009601';
  wall constant uuid := '00000000-0000-4000-8000-000000009603';
  first_worker constant uuid := '00000000-0000-4000-8000-000000009611';
  second_worker constant uuid := '00000000-0000-4000-8000-000000009612';
  first_layer uuid;
  second_layer uuid;
  third_layer uuid;
  elsewhere uuid;
  foreign_task uuid;
  invalid_dependency uuid;
begin
  perform public.sbuild_set_work_approval_route(pid,'direct','Layer scenario uses owner approval');
  insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text)
  values (pid,wall,first_worker,'Primer','Inspect and prime substrate') returning id into first_layer;
  insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text,predecessor_assignment_id)
  values (pid,wall,second_worker,'First coat','Apply first coat to approved primer',first_layer) returning id into second_layer;
  insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text)
  values (pid,wall,second_worker,'Second coat','Apply after first coat is approved') returning id into third_layer;
  update public.sbuild_work_assignments set predecessor_assignment_id = second_layer where id = third_layer;

  insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text)
  values (pid,'00000000-0000-4000-8000-000000009604',second_worker,'Another wall','Complete separate wall')
  returning id into elsewhere;
  insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text)
  values ('00000000-0000-4000-8000-000000009602','00000000-0000-4000-8000-000000009605',
    second_worker,'Other site','Complete separate site') returning id into foreign_task;

  foreach invalid_dependency in array array[first_layer,elsewhere,foreign_task] loop
    begin
      update public.sbuild_work_assignments set predecessor_assignment_id = invalid_dependency where id = first_layer;
      raise exception 'A self-reference or cross-scope predecessor was accepted';
    exception when check_violation then null; end;
  end loop;
  begin
    update public.sbuild_work_assignments set predecessor_assignment_id = third_layer where id = first_layer;
    raise exception 'A three-assignment circular dependency was accepted';
  exception when check_violation then
    if sqlerrm <> 'Assignment predecessors cannot contain a cycle' then raise; end if;
  end;
  perform set_config('test.layer.first',first_layer::text,true);
  perform set_config('test.layer.second',second_layer::text,true);
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009612',true);
insert into public.sbuild_work_assignment_acknowledgements(assignment_id)
values (current_setting('test.layer.second')::uuid);
do $$
begin
  begin
    update public.sbuild_work_assignments set predecessor_assignment_id = null
    where id = current_setting('test.layer.second')::uuid;
    raise exception 'A worker removed the predecessor';
  exception when insufficient_privilege then null; end;
  begin
    update public.sbuild_work_assignments set status = 'in_progress' where id = current_setting('test.layer.second')::uuid;
    raise exception 'Work started before predecessor approval';
  exception when check_violation then
    if sqlerrm <> 'The predecessor must be finally approved before starting or submitting this work' then raise; end if;
  end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009611',true);
insert into public.sbuild_work_assignment_acknowledgements(assignment_id)
values (current_setting('test.layer.first')::uuid);
update public.sbuild_work_assignments set status = 'in_progress' where id = current_setting('test.layer.first')::uuid;
insert into public.sbuild_work_reports (id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
values ('00000000-0000-4000-8000-000000009631','00000000-0000-4000-8000-000000009601',
 '00000000-0000-4000-8000-000000009603',auth.uid(),'submitted','2025-06-10','Primer applied',2,'м²',25,40);
update public.sbuild_work_assignments set status = 'submitted',report_id = '00000000-0000-4000-8000-000000009631'
where id = current_setting('test.layer.first')::uuid;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009612',true);
do $$
begin
  begin
    update public.sbuild_work_assignments set status = 'in_progress' where id = current_setting('test.layer.second')::uuid;
    raise exception 'A submitted predecessor was mistaken for a finally approved predecessor';
  exception when check_violation then
    if sqlerrm <> 'The predecessor must be finally approved before starting or submitting this work' then raise; end if;
  end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009610',true);
-- This synthetic layer does not require photo evidence.
select public.sbuild_set_work_photo_requirements('00000000-0000-4000-8000-000000009631',
  false,false,false,false,false);
select public.sbuild_finalize_work_report('00000000-0000-4000-8000-000000009631');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009612',true);
update public.sbuild_work_assignments set status = 'in_progress' where id = current_setting('test.layer.second')::uuid;
insert into public.sbuild_work_reports (id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
values ('00000000-0000-4000-8000-000000009632','00000000-0000-4000-8000-000000009601',
 '00000000-0000-4000-8000-000000009603',auth.uid(),'submitted','2025-06-11','First coat applied',2,'м²',30,45);
update public.sbuild_work_assignments set status = 'submitted',report_id = '00000000-0000-4000-8000-000000009632'
where id = current_setting('test.layer.second')::uuid;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009610',true);
do $$
begin
  begin
    update public.sbuild_work_assignments set predecessor_assignment_id = null where id = current_setting('test.layer.second')::uuid;
    raise exception 'The manager changed a predecessor after downstream work began';
  exception when check_violation then
    if sqlerrm <> 'A predecessor can only be changed before work starts' then raise; end if;
  end;
  assert exists (select 1 from public.sbuild_work_assignments task where task.id = current_setting('test.layer.second')::uuid
    and task.status = 'submitted' and task.predecessor_assignment_id = current_setting('test.layer.first')::uuid);
end;
$$;
rollback;
