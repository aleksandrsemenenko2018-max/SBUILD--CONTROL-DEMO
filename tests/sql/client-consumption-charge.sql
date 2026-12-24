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

insert into sbuild_private.client_operation_cutovers(project_id,start_day,enabled_by)
values ('00000000-0000-4000-8000-000000009701',date_trunc('week',current_date)::date-7,
  '00000000-0000-4000-8000-000000009710');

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

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009711',true);
select public.sbuild_settle_worker_material('00000000-0000-4000-8000-000000009723',
  current_setting('test.custody.issue')::uuid,'consume',2);
do $$
begin
  perform public.sbuild_consumption_charge_candidates('00000000-0000-4000-8000-000000009701',current_date,current_date);
  raise exception 'A worker read charge candidates';
exception when insufficient_privilege then null;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009710',true);
select public.sbuild_settle_worker_material('00000000-0000-4000-8000-000000009724',
  current_setting('test.custody.issue')::uuid,'return',1);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  today date := (clock_timestamp() at time zone 'Europe/Kyiv')::date;
  worker constant uuid := '00000000-0000-4000-8000-000000009711';
  consumed constant uuid := '00000000-0000-4000-8000-000000009723';
  charge constant uuid := '00000000-0000-4000-8000-000000009725';
  candidate record;
begin
  select * into strict candidate from public.sbuild_consumption_charge_candidates(pid,today,today);
  assert candidate.actor_id = worker and candidate.operation_id = consumed and candidate.quantity = 2;
  assert candidate.charge_date = today and candidate.zone_label = 'Custody workshop'
    and candidate.unit = 'kg' and candidate.material = 'Synthetic compound';
  assert not exists (select 1 from public.sbuild_consumption_charge_candidates(pid,today - 1,today - 1));
  begin
    perform public.sbuild_confirm_consumption_client_charge(pid,worker,consumed,charge,5900,false);
    raise exception 'An unchecked client charge was recorded';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_confirm_consumption_client_charge(pid,auth.uid(),
      '00000000-0000-4000-8000-000000009724',charge,5900,true);
    raise exception 'A return was charged';
  exception when check_violation then null; end;
  assert public.sbuild_confirm_consumption_client_charge(pid,worker,consumed,charge,5900,true) = charge;
  assert public.sbuild_confirm_consumption_client_charge(pid,worker,consumed,charge,5900,true) = charge;
  assert exists(select 1 from public.sbuild_client_report_charges where id=charge
    and amount_cents=11800 and quantity=2 and unit='kg' and unit_price_cents=5900);
  assert not exists (select 1 from public.sbuild_consumption_charge_candidates(pid,today,today));
  assert not exists (select 1 from public.sbuild_published_consumption_margin(pid,today,today));
  begin
    perform public.sbuild_confirm_consumption_client_charge(pid,worker,consumed,
      '00000000-0000-4000-8000-000000009726',5900,true);
    raise exception 'The same consumption was billed twice';
  exception when unique_violation then null; end;
end
$$;
reset role;
do $$
begin
  assert (select cost_cents from sbuild_private.client_consumption_charge_links
    where charge_id = '00000000-0000-4000-8000-000000009725') = 8000;
end
$$;
-- The independent operation review is already tested elsewhere. Seed its approved result
-- here and exercise the actual publication and amount returned for the selected interval.
insert into sbuild_private.client_operations
  (id,project_id,zone_id,label,quantity,unit,subtotal,closed_by,reviewed_by,reviewed_at)
values ('00000000-0000-4000-8000-000000009727','00000000-0000-4000-8000-000000009701',
 '00000000-0000-4000-8000-000000009703','Reviewed work',1,'m²',100,
 '00000000-0000-4000-8000-000000009710','00000000-0000-4000-8000-000000009713',statement_timestamp());
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009710',true);
do $$ declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  other constant uuid := '00000000-0000-4000-8000-000000009702';
  operation constant uuid := '00000000-0000-4000-8000-000000009727';
  charge constant uuid := '00000000-0000-4000-8000-000000009725';
  today date := (statement_timestamp() at time zone 'Europe/Kyiv')::date;
  item record;
begin
  assert public.sbuild_publish_client_operation(operation,today,today,array[charge],'[]'::jsonb);
  assert not public.sbuild_publish_client_operation(operation,today,today,array[charge],'[]'::jsonb);
  select * into strict item from public.sbuild_published_consumption_margin(pid,today,today);
  assert item.charge_id=charge and item.charged_cents='11800' and item.cost_cents='8000' and item.margin_cents='3800';
  assert not exists(select 1 from public.sbuild_published_consumption_margin(pid,today-1,today));
  assert not exists(select 1 from public.sbuild_published_consumption_margin(other,today,today));
  select * into strict item from public.sbuild_client_operation_charge_details(pid,today,today);
  assert item.subtotal='11800' and item.unit='kg' and item.quantity='2' and item.unit_price_cents='5900';
  assert not (to_jsonb(item) ?| array['cost_cents','margin_cents','actor_id','operation_id_source']);
end;
$$;
rollback;
