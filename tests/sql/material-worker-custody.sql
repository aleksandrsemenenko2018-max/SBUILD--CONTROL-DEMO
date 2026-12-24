-- Use the disposable integrated assignment and warehouse fixture only.
begin;
insert into public.sbuild_projects (id,name) values
 ('00000000-0000-4000-8000-000000009701','Custody test site'),
 ('00000000-0000-4000-8000-000000009702','Different custody site');
insert into public.sbuild_zones (id,project_id,name) values
 ('00000000-0000-4000-8000-000000009703','00000000-0000-4000-8000-000000009701','Custody workshop'),
 ('00000000-0000-4000-8000-000000009704','00000000-0000-4000-8000-000000009702','Different workshop');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009710','Director','owner',true),
 ('00000000-0000-4000-8000-000000009711','Installer','worker',true),
 ('00000000-0000-4000-8000-000000009712','Peer installer','worker',true),
 ('00000000-0000-4000-8000-000000009713','Other site foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000009711'),
 ('00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000009712'),
 ('00000000-0000-4000-8000-000000009702','00000000-0000-4000-8000-000000009713');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009711',true);
insert into public.sbuild_material_requests
  (id,project_id,zone_id,requested_by,work_type,material_name,unit,quantity,status)
values ('00000000-0000-4000-8000-000000009720','00000000-0000-4000-8000-000000009701',
  '00000000-0000-4000-8000-000000009703','00000000-0000-4000-8000-000000009711',
  'Preparation','Synthetic compound','kg',10,'requested');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009710',true);
update public.sbuild_material_requests set status = 'approved'
  where id = '00000000-0000-4000-8000-000000009720';
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  zone constant uuid := '00000000-0000-4000-8000-000000009703';
  worker constant uuid := '00000000-0000-4000-8000-000000009711';
  issue_operation constant uuid := '00000000-0000-4000-8000-000000009722';
  request constant uuid := '00000000-0000-4000-8000-000000009720';
  issued uuid;
begin
  perform public.sbuild_record_inventory_once('00000000-0000-4000-8000-000000009721',pid,
    'receipt','Synthetic compound','kg',10,zone,request,40,55);
  begin
    perform public.sbuild_issue_material_to_worker(issue_operation,pid,
      '00000000-0000-4000-8000-000000009704',worker,'Synthetic compound','kg',3,request,40,55);
    raise exception 'A different project zone accepted a custody issue';
  exception when invalid_parameter_value then null; end;
  issued := public.sbuild_issue_material_to_worker(issue_operation,pid,zone,worker,'Synthetic compound','kg',3,request,40,55);
  assert public.sbuild_issue_material_to_worker(issue_operation,pid,zone,worker,'Synthetic compound','kg',3,request,40,55) = issued;
  begin
    perform public.sbuild_issue_material_to_worker(issue_operation,pid,zone,
      '00000000-0000-4000-8000-000000009712','Synthetic compound','kg',3,request,40,55);
    raise exception 'The same issue operation changed its recipient';
  exception when invalid_parameter_value then null; end;
  assert (select sum(m.quantity) from public.sbuild_inventory_movements m where m.project_id = pid) = 7;
  perform set_config('test.custody.issue',issued::text,true);
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009712',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_material_worker_issues);
  begin
    perform public.sbuild_settle_worker_material('00000000-0000-4000-8000-000000009723',
      current_setting('test.custody.issue')::uuid,'consume',2);
    raise exception 'A coworker settled another worker’s materials';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009711',true);
do $$
declare
  issue constant uuid := current_setting('test.custody.issue')::uuid;
  consumption constant uuid := '00000000-0000-4000-8000-000000009723';
begin
  assert exists (select 1 from public.sbuild_material_worker_issues w where w.movement_id = issue and w.quantity = 3);
  assert public.sbuild_settle_worker_material(consumption,issue,'consume',2);
  assert public.sbuild_settle_worker_material(consumption,issue,'consume',2);
  begin
    perform public.sbuild_settle_worker_material(consumption,issue,'consume',1);
    raise exception 'A retry modified its own quantity';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_settle_worker_material('00000000-0000-4000-8000-000000009724',issue,'return',1);
    raise exception 'A worker credited warehouse stock without a manager';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.sbuild_material_worker_settlements) = 1;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009713',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_material_worker_settlements);
  begin
    perform public.sbuild_settle_worker_material('00000000-0000-4000-8000-000000009724',
      current_setting('test.custody.issue')::uuid,'return',1);
    raise exception 'A foreign manager credited stock on another project';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009710',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  issue constant uuid := current_setting('test.custody.issue')::uuid;
  return_operation constant uuid := '00000000-0000-4000-8000-000000009724';
begin
  assert (select sum(m.quantity) from public.sbuild_inventory_movements m where m.project_id = pid) = 7;
  assert public.sbuild_settle_worker_material(return_operation,issue,'return',1);
  assert public.sbuild_settle_worker_material(return_operation,issue,'return',1);
  begin
    perform public.sbuild_settle_worker_material('00000000-0000-4000-8000-000000009725',issue,'consume',0.001);
    raise exception 'An extra operation settled more than the issued amount';
  exception when check_violation then null; end;
  assert (select sum(m.quantity) from public.sbuild_inventory_movements m where m.project_id = pid) = 8;
  assert (select count(*) from public.sbuild_inventory_movements m where m.project_id = pid) = 3;
  assert (select count(*) from public.sbuild_material_worker_settlements) = 2;
  assert exists (select 1 from public.sbuild_material_request_progress
    where request_id = '00000000-0000-4000-8000-000000009720'
      and received_quantity = 10 and issued_quantity = 3);
  assert (select w.quantity - w.settled_quantity from public.sbuild_material_worker_issues w where w.movement_id = issue) = 0;
end;
$$;
-- Put the issue and settlement on opposite sides of a Kyiv reporting boundary.
reset role;
update public.sbuild_inventory_movements
set created_at = '2026-01-09 21:59:59+00'
where id = current_setting('test.custody.issue')::uuid;
update public.sbuild_material_worker_settlements
set recorded_at = '2026-01-09 22:00:00+00'
where issue_id = current_setting('test.custody.issue')::uuid;
insert into public.sbuild_inventory_movements
  (project_id,kind,quantity,purchase_price,customer_price,created_at)
values
  ('00000000-0000-4000-8000-000000009701','issue',-0.5,10,14,'2026-01-10 12:00:00+00'),
  ('00000000-0000-4000-8000-000000009702','issue',-99,10,14,'2026-01-10 12:00:00+00');

set local role authenticated;
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  summary record;
begin
  select * into strict summary from public.sbuild_material_issue_margin(pid,'2026-01-09','2026-01-09');
  assert (summary.priced_issues,summary.unpriced_issues,summary.cost_cents,summary.margin_cents) = (0,0,'0','0');
  select * into strict summary from public.sbuild_material_issue_margin(pid,'2026-01-10','2026-01-10');
  assert (summary.priced_issues,summary.unpriced_issues) = (2,0);
  assert (summary.cost_cents,summary.customer_value_cents,summary.margin_cents) = ('8500','11700','3200');
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009711',true);
do $$
begin
  begin
    perform public.sbuild_material_issue_margin('00000000-0000-4000-8000-000000009701','2026-01-10','2026-01-10');
    raise exception 'Worker custody access exposed project material prices';
  exception when insufficient_privilege then null; end;
end;
$$;
rollback;
