begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$
declare
  request uuid := '00000000-0000-4000-8000-000000000035';
  project uuid := '00000000-0000-4000-8000-000000000010';
  own_zone uuid := '00000000-0000-4000-8000-000000000040';
  foreign_zone uuid := '00000000-0000-4000-8000-000000000041';
  candidate_zone uuid;
  malformed record;
begin
  foreach candidate_zone in array array[null::uuid,foreign_zone] loop
    begin
      insert into public.sbuild_material_requests
        (id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
      values (request,project,candidate_zone,auth.uid(),'requested','Finish','Mortar','kg',10);
      raise exception 'A missing or foreign zone was accepted';
    exception when check_violation then null;
    end;
  end loop;
  begin
    insert into public.sbuild_material_requests
      (id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
    values (request,project,own_zone,auth.uid(),'requested','   ','Mortar','kg',10);
    raise exception 'The request omitted its work type';
  exception when check_violation then null;
  end;
  begin
    insert into public.sbuild_material_requests
      (id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
    values (request,null,own_zone,auth.uid(),'requested','Finish','Mortar','kg',10);
    raise exception 'The request omitted the project';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.sbuild_material_requests
      (id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
    values (request,project,own_zone,auth.uid(),'approved','Finish','Mortar','kg',10);
    raise exception 'Owner approval was bypassed at creation';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.sbuild_material_requests
      (id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
    values (request,project,own_zone,gen_random_uuid(),'requested','Finish','Mortar','kg',10);
    raise exception 'Another requester was impersonated';
  exception when insufficient_privilege then null;
  end;
  -- Each case invalidates exactly one material request field.
  for malformed in select * from (values
    ('missing work type',null::text,'Mortar','kg',10::numeric),
    ('missing material','Finish',null,'kg',10),
    ('blank material','Finish','   ','kg',10),
    ('long material','Finish',repeat('m',201),'kg',10),
    ('missing unit','Finish','Mortar',null,10),
    ('blank unit','Finish','Mortar','   ',10),
    ('long unit','Finish','Mortar',repeat('u',31),10),
    ('missing quantity','Finish','Mortar','kg',null),
    ('zero quantity','Finish','Mortar','kg',0),
    ('negative quantity','Finish','Mortar','kg',-1),
    ('unbounded quantity','Finish','Mortar','kg','Infinity'::numeric),
    ('undefined quantity','Finish','Mortar','kg','NaN'::numeric),
    ('quantity above maximum','Finish','Mortar','kg',1000000001)
  ) rejected(field,work_type,material_name,unit,quantity) loop
    begin
      insert into public.sbuild_material_requests
        (id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
      values (request,project,own_zone,auth.uid(),'requested',
        malformed.work_type,malformed.material_name,malformed.unit,malformed.quantity);
      raise exception 'The server accepted an incomplete request: %',malformed.field;
    exception when check_violation then null;
    end;
  end loop;
  if exists (select 1 from public.sbuild_material_requests where id = request) then
    raise exception 'A rejected request left behind a partial row';
  end if;
  insert into public.sbuild_material_requests
    (id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
  values (request,project,own_zone,auth.uid(),'requested','Finish','Mortar','kg',10);
  begin
    update public.sbuild_material_requests set status = 'approved' where id = request;
    raise exception 'A requester approved their own order';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
do $$ begin
  begin
    update public.sbuild_material_requests set quantity = 15 where id = '00000000-0000-4000-8000-000000000035';
    raise exception 'Another worker modified the request';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare
  request uuid := '00000000-0000-4000-8000-000000000035';
begin
  begin
    update public.sbuild_material_requests set status = 'delivered' where id = request;
    raise exception 'Delivery bypassed approval and ordering';
  exception when check_violation then null;
  end;
  update public.sbuild_material_requests set status = 'approved' where id = request;
  begin
    update public.sbuild_material_requests set work_type = 'Other work' where id = request;
    raise exception 'Approval was reused for a different work type';
  exception when check_violation then null;
  end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$
declare
  request uuid := '00000000-0000-4000-8000-000000000035';
  project uuid := '00000000-0000-4000-8000-000000000010';
  own_zone uuid := '00000000-0000-4000-8000-000000000040';
  operation uuid := gen_random_uuid();
  issue uuid;
begin
  update public.sbuild_material_requests set status = 'ordered' where id = request;
  begin
    perform public.sbuild_record_inventory_once(gen_random_uuid(),project,'receipt','Adhesive','kg',10,own_zone,request);
    raise exception 'A different material was received against the request';
  exception when check_violation then null;
  end;
  perform public.sbuild_record_inventory_once(gen_random_uuid(),project,'receipt','Mortar','kg',10,own_zone,request);
  update public.sbuild_material_requests set status = 'delivered' where id = request;
  perform public.sbuild_record_inventory_once(gen_random_uuid(),project,'receipt','Mortar','t',10,own_zone);
  begin
    perform public.sbuild_record_inventory_once(gen_random_uuid(),project,'issue','Mortar','t',2,own_zone,request);
    raise exception 'The issued unit differed from the approved request';
  exception when check_violation then null;
  end;
  issue := public.sbuild_record_inventory_once(operation,project,'issue','Mortar','kg',4,own_zone,request,24.35,39.10);
  assert public.sbuild_record_inventory_once(operation,project,'issue','Mortar','kg',4,own_zone,request,24.35,39.10) = issue;
  begin
    perform public.sbuild_record_inventory_once(operation,project,'issue','Mortar','kg',4,own_zone,request,39.10,24.35);
    raise exception 'Retry swapped purchase and customer prices';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform purchase_price,customer_price from public.sbuild_inventory_movements where id = issue;
    raise exception 'Project operator read the private price columns';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.sbuild_inventory_movements where request_id = request and kind = 'issue') = 1;
  assert (select sum(-quantity) from public.sbuild_inventory_movements where request_id = request and kind = 'issue') = 4;
end $$;

reset role;
do $$
begin
  assert exists (select 1 from public.sbuild_inventory_movements
    where request_id = '00000000-0000-4000-8000-000000000035' and kind = 'issue'
      and quantity = -4 and purchase_price = 24.35 and customer_price = 39.10);
end
$$;

rollback;
