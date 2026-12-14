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
end $$;
rollback;
