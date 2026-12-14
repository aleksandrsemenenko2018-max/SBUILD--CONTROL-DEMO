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
do $$ declare
  project constant uuid := '00000000-0000-4000-8000-000000009801';
  supplier constant uuid := '00000000-0000-4000-8000-000000009826';
  operation constant uuid := '00000000-0000-4000-8000-000000009827';
begin
  assert public.sbuild_save_project_supplier(project,supplier,0,operation,' First name ',false)=1;
  assert public.sbuild_save_project_supplier(project,supplier,0,operation,'First name',false)=1;
  begin
    perform public.sbuild_save_project_supplier(project,supplier,0,operation,'Different name',false);
    raise exception 'Operation reuse accepted a changed payload';
  exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
do $$ declare
  project constant uuid := '00000000-0000-4000-8000-000000009801';
  foreign_project constant uuid := '00000000-0000-4000-8000-000000009802';
  supplier constant uuid := '00000000-0000-4000-8000-000000009826';
  request constant uuid := '00000000-0000-4000-8000-000000009821';
  shipment constant uuid := '00000000-0000-4000-8000-000000009825';
begin
  assert (select name from public.sbuild_project_supplier_directory(project))='First name';
  assert public.sbuild_create_material_shipment_from_supplier(shipment,request,supplier,'2027-01-10','urgent')=shipment;
  assert public.sbuild_create_material_shipment('00000000-0000-4000-8000-000000009835',request,'Manual','2027-01-10','standard')
    = '00000000-0000-4000-8000-000000009835';
  begin
    perform public.sbuild_save_project_supplier(project,supplier,1,gen_random_uuid(),'Unauthorized',false);
    raise exception 'Foreman edited directory';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_project_supplier_directory(foreign_project);
    raise exception 'Foreman read foreign directory';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
do $$ declare
  project constant uuid := '00000000-0000-4000-8000-000000009801';
  foreign_project constant uuid := '00000000-0000-4000-8000-000000009802';
  supplier constant uuid := '00000000-0000-4000-8000-000000009826';
  request constant uuid := '00000000-0000-4000-8000-000000009821';
begin
  assert public.sbuild_save_project_supplier(project,supplier,1,gen_random_uuid(),'Second name',false)=2;
  begin
    perform public.sbuild_save_project_supplier(project,supplier,1,gen_random_uuid(),'Stale edit',false);
    raise exception 'Stale revision overwrote newer name';
  exception when serialization_failure then null; end;
  assert public.sbuild_save_project_supplier(project,supplier,2,gen_random_uuid(),'Second name',true)=3;
  assert (select archived from public.sbuild_project_supplier_directory(project));
  assert public.sbuild_save_project_supplier(foreign_project,'00000000-0000-4000-8000-000000009828',0,gen_random_uuid(),'Foreign',false)=1;
  begin
    perform public.sbuild_create_material_shipment_from_supplier(gen_random_uuid(),request,
      '00000000-0000-4000-8000-000000009828','2027-01-10','urgent');
    raise exception 'Foreign supplier attached';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
do $$ declare
  project constant uuid := '00000000-0000-4000-8000-000000009801';
  supplier constant uuid := '00000000-0000-4000-8000-000000009826';
  request constant uuid := '00000000-0000-4000-8000-000000009821';
  shipment constant uuid := '00000000-0000-4000-8000-000000009825';
begin
  assert not exists(select 1 from public.sbuild_project_supplier_directory(project));
  assert public.sbuild_create_material_shipment_from_supplier(shipment,request,supplier,'2027-01-10','urgent')=shipment;
  assert (select supplier_name from public.sbuild_material_shipments where id=shipment)='First name';
  assert (select count(*) from public.sbuild_material_shipment_events where shipment_id=shipment)=1;
  begin
    perform public.sbuild_create_material_shipment_from_supplier(gen_random_uuid(),request,supplier,'2027-01-10','urgent');
    raise exception 'New shipment used archived supplier';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.sbuild_project_supplier_revisions
    where supplier_id='00000000-0000-4000-8000-000000009826')=3;
  assert not exists(select 1 from public.sbuild_inventory_movements
    where request_id='00000000-0000-4000-8000-000000009821');
end $$;
rollback;
