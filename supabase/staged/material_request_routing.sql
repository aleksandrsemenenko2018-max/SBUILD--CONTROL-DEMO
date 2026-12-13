-- A director explicitly chooses each project's procurement recipient.
begin;

create table public.sbuild_material_request_routes (
  project_id uuid primary key references public.sbuild_projects(id),
  manager_id uuid,
  configured_by uuid not null,
  configured_at timestamptz not null default clock_timestamp()
);

create table public.sbuild_material_request_assignments (
  request_id uuid primary key references public.sbuild_material_requests(id),
  project_id uuid not null references public.sbuild_projects(id),
  manager_id uuid not null,
  approved_by uuid not null,
  assigned_at timestamptz not null default clock_timestamp(),
  acknowledged_at timestamptz
);
create index sbuild_material_request_assignments_project_idx
  on public.sbuild_material_request_assignments(project_id,manager_id,assigned_at);

alter table public.sbuild_material_request_routes enable row level security;
alter table public.sbuild_material_request_assignments enable row level security;
revoke all on public.sbuild_material_request_routes,public.sbuild_material_request_assignments from public,anon,authenticated;
grant select on public.sbuild_material_request_routes,public.sbuild_material_request_assignments to authenticated;

create policy material_request_route_read on public.sbuild_material_request_routes for select to authenticated using (
  sbuild_private.is_owner() and sbuild_private.can_manage_project(project_id)
);
create policy material_request_assignment_read on public.sbuild_material_request_assignments for select to authenticated using (
  sbuild_private.can_manage_project(project_id) and (sbuild_private.is_owner() or manager_id = (select auth.uid()))
);

-- Use the role-and-membership rules for the known baseline managers. At acknowledgment,
-- the recipient's current session is separately checked by the existing project guard.
create function sbuild_private.material_route_manager_eligible(pid uuid,manager uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  manager_role text;
begin
  select profile.role into manager_role from public.sbuild_profiles profile
  where profile.user_id = manager and profile.active
  for share;
  if manager_role = 'owner' then return true; end if;
  if manager_role is distinct from 'foreman' then return false; end if;
  perform 1 from public.sbuild_project_members member
  where member.project_id = pid and member.user_id = manager for share;
  return found;
end;
$$;
revoke execute on function sbuild_private.material_route_manager_eligible(uuid,uuid) from public,anon,authenticated;

create function public.sbuild_material_request_manager_roster(p_project_id uuid)
returns table (user_id uuid,full_name text) language sql stable security definer set search_path = '' as $$
  select profile.user_id,profile.full_name
  from public.sbuild_project_members member
  join public.sbuild_profiles profile on profile.user_id = member.user_id
  where member.project_id = p_project_id and profile.active and profile.role = 'foreman'
    and sbuild_private.is_owner() and sbuild_private.can_manage_project(p_project_id)
  order by profile.full_name,profile.user_id;
$$;
revoke execute on function public.sbuild_material_request_manager_roster(uuid) from public,anon;
grant execute on function public.sbuild_material_request_manager_roster(uuid) to authenticated;

create function public.sbuild_set_material_request_manager(p_project_id uuid,p_manager_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  previous_manager uuid;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_manage_project(p_project_id) is distinct from true
    or not exists (select 1 from public.sbuild_projects project where project.id = p_project_id) then
    raise insufficient_privilege using message = 'Only a project owner can configure procurement routing';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild:material-routing:' || p_project_id,0));
  if p_manager_id is not null and not sbuild_private.material_route_manager_eligible(p_project_id,p_manager_id) then
    raise invalid_parameter_value using message = 'Choose an active manager for this project';
  end if;

  select route.manager_id into previous_manager from public.sbuild_material_request_routes route
  where route.project_id = p_project_id;
  if previous_manager is not distinct from p_manager_id then return true; end if;
  insert into public.sbuild_material_request_routes(project_id,manager_id,configured_by)
    values (p_project_id,p_manager_id,actor)
  on conflict (project_id) do update
    set manager_id = excluded.manager_id,configured_by = excluded.configured_by,configured_at = excluded.configured_at;
  insert into public.sbuild_audit_log(actor_id,entity_table,entity_id,action,details)
    values (actor,'sbuild_material_request_routes',p_project_id,'update',
      jsonb_build_object('previous_manager_id',previous_manager,'manager_id',p_manager_id));
  return true;
end;
$$;

create function sbuild_private.assign_approved_material_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  recipient uuid;
begin
  if old.status is distinct from 'requested' or new.status is distinct from 'approved' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sbuild:material-routing:' || new.project_id,0));
  select route.manager_id into recipient from public.sbuild_material_request_routes route
  where route.project_id = new.project_id;
  if recipient is null or not sbuild_private.material_route_manager_eligible(new.project_id,recipient) then
    return new;
  end if;
  insert into public.sbuild_material_request_assignments(request_id,project_id,manager_id,approved_by)
  values (new.id,new.project_id,recipient,actor)
  on conflict (request_id) do nothing;
  return new;
end;
$$;
revoke execute on function sbuild_private.assign_approved_material_request() from public,anon,authenticated;
create trigger assign_approved_material_request after update of status on public.sbuild_material_requests
  for each row execute function sbuild_private.assign_approved_material_request();

create function public.sbuild_acknowledge_material_request_assignment(p_request_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  assignment public.sbuild_material_request_assignments%rowtype;
begin
  if actor is null then raise insufficient_privilege using message = 'Sign in to acknowledge procurement'; end if;
  select item.* into assignment from public.sbuild_material_request_assignments item
  where item.request_id = p_request_id and item.manager_id = actor for update;
  if not found or sbuild_private.can_manage_project(assignment.project_id) is distinct from true
    or not sbuild_private.material_route_manager_eligible(assignment.project_id,actor) then
    raise insufficient_privilege using message = 'Only the assigned active manager can acknowledge procurement';
  end if;
  if assignment.acknowledged_at is null then
    update public.sbuild_material_request_assignments set acknowledged_at = clock_timestamp()
    where request_id = p_request_id;
  end if;
  return true;
end;
$$;

revoke execute on function public.sbuild_set_material_request_manager(uuid,uuid),
  public.sbuild_acknowledge_material_request_assignment(uuid) from public,anon;
grant execute on function public.sbuild_set_material_request_manager(uuid,uuid),
  public.sbuild_acknowledge_material_request_assignment(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
