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
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000009801';
 z constant uuid := '00000000-0000-4000-8000-000000009803';
 r constant uuid := '00000000-0000-4000-8000-000000009821';
 op constant uuid := '00000000-0000-4000-8000-000000009861';
begin
 perform public.sbuild_record_inventory_once(gen_random_uuid(),p,'receipt','Material','kg',8,z,r,20);
 -- 2 units were received before linking. The new receipt exactly reaches 10.
 begin
   perform public.sbuild_record_inventory_once(op,p,'receipt','Material','kg',2,z,r,20);
   raise exception 'Unapproved excess posted';
 exception when check_violation then null; end;
 assert (select sum(quantity) from public.sbuild_inventory_movements where request_id=r)=10;
 -- Unlinked actuals are not forced under a cap.
 perform public.sbuild_record_inventory_once(gen_random_uuid(),p,'receipt','Unestimated','kg',99,z,null,20);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
select public.sbuild_propose_material_overrun('00000000-0000-4000-8000-000000009862','00000000-0000-4000-8000-000000009821',4000,'Supplier quote');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
select public.sbuild_review_material_overrun('00000000-0000-4000-8000-000000009862','accepted','Checked quote');
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000009801';
 z constant uuid := '00000000-0000-4000-8000-000000009803';
 r constant uuid := '00000000-0000-4000-8000-000000009821';
 op constant uuid := '00000000-0000-4000-8000-000000009861';
 posted uuid;
begin
 begin
   perform public.sbuild_record_inventory_once(op,p,'receipt','Material','kg',3,z,r,20);
   raise exception 'Approval was insufficient for this purchase';
 exception when check_violation then null; end;
 posted := public.sbuild_record_inventory_once(op,p,'receipt','Material','kg',2,z,r,20);
 assert public.sbuild_record_inventory_once(op,p,'receipt','Material','kg',2,z,r,20)=posted;
 assert (select sum(quantity) from public.sbuild_inventory_movements where request_id=r)=12;
 begin
   perform public.sbuild_record_inventory_once(gen_random_uuid(),p,'receipt','Material','kg',1,z,r,20);
   raise exception 'Approval was reused for another purchase';
 exception when check_violation then null; end;
 perform public.sbuild_record_inventory_once(gen_random_uuid(),p,'issue','Material','kg',1,z,r,20);
end $$;
rollback;
