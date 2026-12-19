begin;

create function public.sbuild_change_project_status(p_project_id uuid,p_expected text,p_next text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  current_status text;
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'An active owner with project access must change its status';
  end if;
  if p_expected is null or p_next is null or p_expected not in ('active','completed')
    or p_next not in ('active','completed') or p_expected = p_next then
    raise invalid_parameter_value using message = 'Choose a transition between active and completed';
  end if;
  select project.status::text into current_status
    from public.sbuild_projects project where project.id = p_project_id for update;
  if not found then raise no_data_found using message = 'Project not found'; end if;
  if current_status = p_next then return current_status; end if;
  if current_status is distinct from p_expected then
    raise serialization_failure using message = 'Project status changed, reload before trying again';
  end if;
  if p_next = 'completed' then
    update public.sbuild_projects set status = 'completed' where id = p_project_id;
  else
    update public.sbuild_projects set status = 'active' where id = p_project_id;
  end if;
  return p_next;
end;
$$;
revoke execute on function public.sbuild_change_project_status(uuid,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_change_project_status(uuid,text,text) to authenticated;

commit;
