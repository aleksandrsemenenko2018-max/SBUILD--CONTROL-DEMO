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
insert into public.sbuild_estimate_items values
 ('00000000-0000-4000-8000-000000009840','00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803','Candidate','kg','approved');
set local role authenticated;
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000009801';
 request constant uuid := '00000000-0000-4000-8000-000000009821';
 item constant uuid := '00000000-0000-4000-8000-000000009840';
 op constant uuid := '00000000-0000-4000-8000-000000009885';
begin
 assert public.sbuild_link_material_request_estimate_item(request,item)=request;
 assert public.sbuild_set_material_estimate_purchase_budget(p,request,op,10000,'Agreed internal procurement cap')=op;
 assert public.sbuild_set_material_estimate_purchase_budget(p,request,op,10000,'Agreed internal procurement cap')=op;
 assert public.sbuild_material_estimate_purchase_budget(p,request)=10000;
 begin
   perform public.sbuild_set_material_estimate_purchase_budget(p,request,op,12000,'Agreed internal procurement cap');
   raise exception 'Budget changed through reused operation';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
do $$ declare
 p constant uuid:='00000000-0000-4000-8000-000000009801';
 z constant uuid:='00000000-0000-4000-8000-000000009803';
 r constant uuid:='00000000-0000-4000-8000-000000009821';
 op constant uuid:='00000000-0000-4000-8000-000000009886';
begin
 begin
   perform public.sbuild_material_estimate_purchase_budget(p,r);
   raise exception 'Non-owner read the owner-only cap';
 exception when insufficient_privilege then null; end;
 perform public.sbuild_record_inventory_once(gen_random_uuid(),p,'receipt','Material','kg',1,z,r,90);
 begin
   perform public.sbuild_record_inventory_once(op,p,'receipt','Material','kg',1,z,r,15);
   raise exception 'Buy passed the money ceiling with ample quantity available';
 exception when check_violation then null; end;
 begin
   perform public.sbuild_record_inventory_once(gen_random_uuid(),p,'receipt','Material','kg',1,z,r,0);
   raise exception 'Missing purchase price bypassed the budget';
 exception when check_violation then null; end;
 perform public.sbuild_record_inventory_once(gen_random_uuid(),p,'receipt','Без кошторису','kg',1,z,null,999);
end $$;
select public.sbuild_propose_material_overrun('00000000-0000-4000-8000-000000009887','00000000-0000-4000-8000-000000009821',500,'Price quote');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
select public.sbuild_review_material_overrun('00000000-0000-4000-8000-000000009887','accepted','Agreed');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
do $$ declare
 p constant uuid:='00000000-0000-4000-8000-000000009801';
 z constant uuid:='00000000-0000-4000-8000-000000009803';
 r constant uuid:='00000000-0000-4000-8000-000000009821';
 op constant uuid:='00000000-0000-4000-8000-000000009886';
 posted uuid;
begin
 posted:=public.sbuild_record_inventory_once(op,p,'receipt','Material','kg',1,z,r,15);
 assert public.sbuild_record_inventory_once(op,p,'receipt','Material','kg',1,z,r,15)=posted;
 begin
   perform public.sbuild_record_inventory_once(gen_random_uuid(),p,'receipt','Material','kg',1,z,r,1);
   raise exception 'Used monetary approval passed another purchase';
 exception when check_violation then null; end;
end $$;
rollback;
