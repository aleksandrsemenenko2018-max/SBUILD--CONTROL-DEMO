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
values('00000000-0000-4000-8000-000000009821','00000000-0000-4000-8000-000000009801',
 '00000000-0000-4000-8000-000000009803','requested',auth.uid(),'Assembly','Material','kg',2);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
select public.sbuild_set_material_request_manager('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009811');
update public.sbuild_material_requests set status='approved' where id='00000000-0000-4000-8000-000000009821';
reset role;
insert into public.sbuild_zones(id,project_id,name) values
 ('00000000-0000-4000-8000-000000009805','00000000-0000-4000-8000-000000009801','Another zone');
insert into public.sbuild_estimate_items values
 ('00000000-0000-4000-8000-000000009840','00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803','Candidate','kg','approved'),
 ('00000000-0000-4000-8000-000000009841','00000000-0000-4000-8000-000000009802','00000000-0000-4000-8000-000000009804','Foreign','kg','approved'),
 ('00000000-0000-4000-8000-000000009842','00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009805','Wrong zone','kg','approved'),
 ('00000000-0000-4000-8000-000000009843','00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803','Wrong unit','m²','approved');
insert into public.sbuild_inventory_movements(id,project_id,zone_id,request_id,material_name,unit,quantity,kind,created_at)
values('00000000-0000-4000-8000-000000009844','00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803',
 '00000000-0000-4000-8000-000000009821','Material','kg',2,'receipt',clock_timestamp()-interval '1 day');
set local role authenticated;
do $$ declare
 request constant uuid := '00000000-0000-4000-8000-000000009821';
 item constant uuid := '00000000-0000-4000-8000-000000009840';
 denied uuid;
begin
 assert (select estimate_item_id from public.sbuild_material_estimate_candidates(request))=item;
 foreach denied in array array['00000000-0000-4000-8000-000000009841',
   '00000000-0000-4000-8000-000000009842','00000000-0000-4000-8000-000000009843']::uuid[] loop
   begin
     perform public.sbuild_link_material_request_estimate_item(request,denied);
     raise exception 'Invalid estimate relation accepted';
   exception when check_violation then null; end;
 end loop;
 assert public.sbuild_link_material_request_estimate_item(request,item)=request;
 assert public.sbuild_link_material_request_estimate_item(request,item)=request;
 assert not exists(select 1 from public.sbuild_material_estimate_movement_history);
end $$;
reset role;
insert into public.sbuild_inventory_movements(id,project_id,zone_id,request_id,material_name,unit,quantity,kind,created_at)
values('00000000-0000-4000-8000-000000009845','00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803',
 '00000000-0000-4000-8000-000000009821','Material','kg',2,'receipt',clock_timestamp()+interval '1 second');
set local role authenticated;
do $$ begin
 assert (select movement_id from public.sbuild_material_estimate_movement_history)='00000000-0000-4000-8000-000000009845';
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009813',true);
do $$ begin
 assert not exists(select 1 from public.sbuild_material_estimate_movement_history);
 assert not exists(select 1 from public.sbuild_material_estimate_candidates('00000000-0000-4000-8000-000000009821'));
 begin
  perform public.sbuild_material_estimate_consumption_warning(
    '00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009821');
  raise exception 'Worker read material estimate consumption';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into public.sbuild_inventory_movements(id,project_id,zone_id,request_id,material_name,unit,quantity,kind,created_at)
select v.id,'00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803',
 '00000000-0000-4000-8000-000000009821','Material','kg',v.quantity,v.kind,v.created_at
from (values
 ('00000000-0000-4000-8000-000000009846'::uuid,13,'issue',clock_timestamp()+interval '1 second'),
 ('00000000-0000-4000-8000-000000009847'::uuid,1,'receipt',clock_timestamp()+interval '1 second'),
 ('00000000-0000-4000-8000-000000009848'::uuid,20,'issue',clock_timestamp()-interval '1 second')
) v(id,quantity,kind,created_at);
insert into public.sbuild_material_worker_issues
 (movement_id,project_id,zone_id,worker_id,issued_by,material_name,unit,quantity)
select movement.id,movement.project_id,movement.zone_id,'00000000-0000-4000-8000-000000009813',
 '00000000-0000-4000-8000-000000009810',movement.material_name,movement.unit,movement.quantity
from public.sbuild_inventory_movements movement
where movement.id in ('00000000-0000-4000-8000-000000009846','00000000-0000-4000-8000-000000009848');
insert into public.sbuild_material_worker_settlements(actor_id,operation_id,issue_id,kind,quantity,stock_movement_id)
values
 ('00000000-0000-4000-8000-000000009813','00000000-0000-4000-8000-000000009851',
  '00000000-0000-4000-8000-000000009846','consume',8.999,null),
 ('00000000-0000-4000-8000-000000009813','00000000-0000-4000-8000-000000009852',
  '00000000-0000-4000-8000-000000009846','return',1,'00000000-0000-4000-8000-000000009847'),
 ('00000000-0000-4000-8000-000000009813','00000000-0000-4000-8000-000000009853',
  '00000000-0000-4000-8000-000000009848','consume',20,null);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000009801';
 request constant uuid := '00000000-0000-4000-8000-000000009821';
 limit_row record;
begin
 select * into strict limit_row from public.sbuild_material_estimate_consumption_warning(project,request);
 assert (limit_row.planned_quantity,limit_row.consumed_quantity,limit_row.unit,limit_row.level)=('10','8.999','kg','normal');
 assert not exists(select 1 from public.sbuild_material_estimate_consumption_warning(
   '00000000-0000-4000-8000-000000009802',request));
end $$;
reset role;
insert into public.sbuild_material_worker_settlements(actor_id,operation_id,issue_id,kind,quantity)
values('00000000-0000-4000-8000-000000009813','00000000-0000-4000-8000-000000009854',
 '00000000-0000-4000-8000-000000009846','consume',.001);
set local role authenticated;
do $$ begin
 assert (select level from public.sbuild_material_estimate_consumption_warning(
  '00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009821'))='near';
end $$;
reset role;
insert into public.sbuild_material_worker_settlements(actor_id,operation_id,issue_id,kind,quantity)
values('00000000-0000-4000-8000-000000009813','00000000-0000-4000-8000-000000009855',
 '00000000-0000-4000-8000-000000009846','consume',1.001);
set local role authenticated;
do $$ begin
 assert (select level from public.sbuild_material_estimate_consumption_warning(
  '00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009821'))='over';
end $$;
rollback;
