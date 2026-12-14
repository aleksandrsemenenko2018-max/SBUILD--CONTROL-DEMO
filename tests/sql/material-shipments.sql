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
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
do $$ declare
 shipment constant uuid := '00000000-0000-4000-8000-000000009825';
 request constant uuid := '00000000-0000-4000-8000-000000009821';
begin
 assert public.sbuild_create_material_shipment(shipment,request,' Supplier ','2027-01-10','urgent')=shipment;
 assert public.sbuild_create_material_shipment(shipment,request,'Supplier','2027-01-10','urgent')=shipment;
 assert public.sbuild_advance_material_shipment(shipment,0,'in_transit')=1;
 begin
   perform public.sbuild_advance_material_shipment(shipment,0,'delivered');
   raise exception 'Stale progress overwritten';
 exception when serialization_failure then null; end;
 assert public.sbuild_advance_material_shipment(shipment,1,'delivered')=2;
 assert (select count(*) from public.sbuild_material_shipment_events)=3;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009812',true);
do $$ begin
 assert not exists(select 1 from public.sbuild_material_shipments);
 begin
   perform public.sbuild_advance_material_shipment('00000000-0000-4000-8000-000000009825',2,'delivered');
   raise exception 'Foreign purchaser changed delivery';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009813',true);
do $$ begin
 assert (select status from public.sbuild_material_shipments)='delivered';
 assert (select priority from public.sbuild_material_shipments)='urgent';
 begin
   perform public.sbuild_advance_material_shipment('00000000-0000-4000-8000-000000009825',2,'delivered');
   raise exception 'Requester changed delivery';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 assert (select status from public.sbuild_material_requests where id='00000000-0000-4000-8000-000000009821')='approved';
 assert not exists(select 1 from public.sbuild_inventory_movements where request_id='00000000-0000-4000-8000-000000009821');
end $$;
rollback;
