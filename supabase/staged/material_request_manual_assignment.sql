begin;

create function public.sbuild_manually_assign_material_request(
  p_project_id uuid, p_request_id uuid, p_manager_id uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  request_status text;
  existing_manager uuid;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_manage_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Лише власник об’єкта може передати заявку.';
  end if;

  -- Serialize assignments for the request, including automatic routing on approval.
  select request.status into request_status from public.sbuild_material_requests request
  where request.id = p_request_id and request.project_id = p_project_id
  for update;
  if not found then
    raise insufficient_privilege using message = 'Заявка недоступна в цьому об’єкті.';
  end if;

  select assignment.manager_id into existing_manager
  from public.sbuild_material_request_assignments assignment
  where assignment.request_id = p_request_id;
  if found then
    if existing_manager = p_manager_id then return true; end if;
    raise unique_violation using message = 'Заявку вже передано іншому відповідальному.';
  end if;
  if request_status is distinct from 'approved' then
    raise invalid_parameter_value using message = 'Передати можна лише погоджену заявку.';
  end if;
  if p_manager_id is null or
    sbuild_private.material_route_manager_eligible(p_project_id,p_manager_id) is distinct from true then
    raise invalid_parameter_value using message = 'Оберіть активного відповідального цього об’єкта.';
  end if;

  insert into public.sbuild_material_request_assignments(request_id,project_id,manager_id,approved_by)
  values (p_request_id,p_project_id,p_manager_id,actor);
  insert into public.sbuild_audit_log(actor_id,entity_table,entity_id,action,details)
  values (actor,'sbuild_material_request_assignments',p_request_id,'insert',
    jsonb_build_object('manager_id',p_manager_id,'project_id',p_project_id,'mode','manual'));
  return true;
end;
$$;
revoke execute on function public.sbuild_manually_assign_material_request(uuid,uuid,uuid)
from public,anon,authenticated;
grant execute on function public.sbuild_manually_assign_material_request(uuid,uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
