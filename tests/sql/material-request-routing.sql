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
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
insert into public.sbuild_material_requests
 (id,project_id,zone_id,status,requested_by,work_type,material_name,unit,quantity)
select request.id,request.project_id,request.zone_id,'requested',auth.uid(),'Assembly','Synthetic compound','kg',2
from (values
 ('00000000-0000-4000-8000-000000009821'::uuid,'00000000-0000-4000-8000-000000009801'::uuid,'00000000-0000-4000-8000-000000009803'::uuid),
 ('00000000-0000-4000-8000-000000009822','00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803'),
 ('00000000-0000-4000-8000-000000009823','00000000-0000-4000-8000-000000009802','00000000-0000-4000-8000-000000009804'),
 ('00000000-0000-4000-8000-000000009824','00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009803')
) request(id,project_id,zone_id);

-- One approved request predates configuration, and one belongs to an unconfigured project.
update public.sbuild_material_requests set status = 'approved'
where id in ('00000000-0000-4000-8000-000000009821','00000000-0000-4000-8000-000000009823');
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009801';
begin
  assert (select array_agg(roster.user_id) from public.sbuild_material_request_manager_roster(pid) roster)
    = array['00000000-0000-4000-8000-000000009811'::uuid];
  begin
    perform public.sbuild_set_material_request_manager(pid,'00000000-0000-4000-8000-000000009812');
    raise exception 'An owner selected another project’s manager';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_set_material_request_manager(pid,'00000000-0000-4000-8000-000000009813');
    raise exception 'An owner selected a worker without management authority';
  exception when invalid_parameter_value then null; end;
  assert public.sbuild_set_material_request_manager(pid,'00000000-0000-4000-8000-000000009811');
  assert public.sbuild_set_material_request_manager(pid,'00000000-0000-4000-8000-000000009811');
  assert not exists (select 1 from public.sbuild_material_request_assignments);
end;
$$;
update public.sbuild_material_requests set status = 'approved' where id = '00000000-0000-4000-8000-000000009822';
update public.sbuild_material_requests set status = 'approved' where id = '00000000-0000-4000-8000-000000009822';

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009812',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_material_request_assignments);
  assert not exists (select 1 from public.sbuild_material_request_manager_roster('00000000-0000-4000-8000-000000009801'));
  begin
    perform public.sbuild_acknowledge_material_request_assignment('00000000-0000-4000-8000-000000009822');
    raise exception 'A different project manager acknowledged the assignment';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_set_material_request_manager('00000000-0000-4000-8000-000000009802',auth.uid());
    raise exception 'A nonowner configured procurement routing';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
do $$
declare
  request constant uuid := '00000000-0000-4000-8000-000000009822';
  received timestamptz;
begin
  assert (select count(*) from public.sbuild_material_request_assignments
    where request_id = request and manager_id = auth.uid() and acknowledged_at is null) = 1;
  assert public.sbuild_acknowledge_material_request_assignment(request);
  select acknowledged_at into strict received from public.sbuild_material_request_assignments where request_id = request;
  assert received is not null;
  assert public.sbuild_acknowledge_material_request_assignment(request);
  assert (select acknowledged_at from public.sbuild_material_request_assignments where request_id = request) = received;
end;
$$;

savepoint manual_assignment;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009801';
  rid constant uuid := '00000000-0000-4000-8000-000000009821';
  recipient constant uuid := '00000000-0000-4000-8000-000000009811';
begin
  begin
    perform public.sbuild_manually_assign_material_request(pid,rid,'00000000-0000-4000-8000-000000009812');
    raise exception 'Accepted a manager from another project';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_manually_assign_material_request(pid,'00000000-0000-4000-8000-000000009823',recipient);
    raise exception 'Accepted a request from another project';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_manually_assign_material_request(pid,'00000000-0000-4000-8000-000000009824',recipient);
    raise exception 'Assigned a request before approval';
  exception when invalid_parameter_value then null; end;
  assert public.sbuild_manually_assign_material_request(pid,rid,recipient);
  assert public.sbuild_manually_assign_material_request(pid,rid,recipient);
  begin
    perform public.sbuild_manually_assign_material_request(pid,rid,auth.uid());
    raise exception 'Overwrote the assignment';
  exception when unique_violation then null; end;
  assert (select count(*) from public.sbuild_material_request_assignments
    where request_id = rid and manager_id = recipient) = 1;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009811',true);
do $$
begin
  assert (select count(*) from public.sbuild_material_request_assignments
    where request_id = '00000000-0000-4000-8000-000000009821') = 1;
  begin
    perform public.sbuild_manually_assign_material_request('00000000-0000-4000-8000-000000009801',
      '00000000-0000-4000-8000-000000009821',auth.uid());
    raise exception 'A nonowner assigned the request';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
do $$
begin
  assert (select count(*) from public.sbuild_audit_log
    where entity_table = 'sbuild_material_request_assignments'
    and entity_id = '00000000-0000-4000-8000-000000009821' and details->>'mode' = 'manual') = 1;
end;
$$;
rollback to savepoint manual_assignment;

reset role;
delete from public.sbuild_project_members
where project_id = '00000000-0000-4000-8000-000000009801' and user_id = '00000000-0000-4000-8000-000000009811';
set local role authenticated;
do $$
begin
  assert not exists (select 1 from public.sbuild_material_request_assignments);
  begin
    perform public.sbuild_acknowledge_material_request_assignment('00000000-0000-4000-8000-000000009822');
    raise exception 'Revoked manager retained assignment access';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009810',true);
update public.sbuild_material_requests set status = 'approved' where id = '00000000-0000-4000-8000-000000009824';
select public.sbuild_set_material_request_manager('00000000-0000-4000-8000-000000009801',null);
update public.sbuild_material_requests set status = 'ordered'
where id in ('00000000-0000-4000-8000-000000009821','00000000-0000-4000-8000-000000009823','00000000-0000-4000-8000-000000009824');
reset role;
do $$
begin
  assert (select count(*) from public.sbuild_material_request_assignments
    where project_id in ('00000000-0000-4000-8000-000000009801','00000000-0000-4000-8000-000000009802')) = 1;
  assert exists (select 1 from public.sbuild_material_request_assignments
    where request_id = '00000000-0000-4000-8000-000000009822'
      and approved_by = '00000000-0000-4000-8000-000000009810' and acknowledged_at >= assigned_at);
  assert (select count(*) from public.sbuild_material_requests where status = 'ordered'
    and id in ('00000000-0000-4000-8000-000000009821','00000000-0000-4000-8000-000000009823','00000000-0000-4000-8000-000000009824')) = 3;
  assert (select count(*) from public.sbuild_audit_log
    where entity_table = 'sbuild_material_request_routes' and entity_id = '00000000-0000-4000-8000-000000009801') = 2;
end;
$$;
rollback;
