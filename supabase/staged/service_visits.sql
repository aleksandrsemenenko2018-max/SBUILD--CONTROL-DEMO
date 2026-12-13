-- Requires the project/profile baseline and the staged work assignment roster.
begin;

do $$ begin
  if to_regclass('public.sbuild_projects') is null or to_regclass('public.sbuild_profiles') is null
    or to_regprocedure('sbuild_private.is_owner()') is null
    or to_regprocedure('sbuild_private.can_access_project(uuid)') is null
    or to_regprocedure('sbuild_private.can_manage_project(uuid)') is null
    or to_regprocedure('sbuild_private.work_assignment_roster(uuid)') is null then
    raise exception 'Apply the project/profile baseline and staged work assignments before service visits';
  end if;
end $$;

-- Presence marks a service project without rewriting lifecycle status or history.
create table public.sbuild_service_projects (
  project_id uuid primary key references public.sbuild_projects(id),
  enabled_by uuid not null references public.sbuild_profiles(user_id),
  enabled_at timestamptz not null default statement_timestamp()
);

create table public.sbuild_service_visits (
  id uuid primary key,
  project_id uuid not null references public.sbuild_service_projects(project_id),
  specialist_id uuid not null references public.sbuild_profiles(user_id),
  title text not null check (char_length(title) between 1 and 150),
  scheduled_on date not null check (isfinite(scheduled_on)),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled')),
  created_by uuid not null references public.sbuild_profiles(user_id),
  created_at timestamptz not null default statement_timestamp(),
  closed_by uuid references public.sbuild_profiles(user_id),
  closed_at timestamptz,
  check ((status = 'scheduled' and closed_by is null and closed_at is null)
    or (status in ('completed', 'cancelled') and closed_by is not null and closed_at is not null))
);
create index service_visits_project_date_idx
  on public.sbuild_service_visits(project_id, scheduled_on, id);
create index service_visits_specialist_date_idx
  on public.sbuild_service_visits(specialist_id, scheduled_on, id);

alter table public.sbuild_service_projects enable row level security;
alter table public.sbuild_service_visits enable row level security;
revoke all on public.sbuild_service_projects, public.sbuild_service_visits
  from public, anon, authenticated, service_role;
grant select on public.sbuild_service_projects, public.sbuild_service_visits to authenticated;

create policy service_projects_read on public.sbuild_service_projects for select to authenticated
  using (sbuild_private.can_access_project(project_id));
create policy service_visits_read on public.sbuild_service_visits for select to authenticated using (
  sbuild_private.can_manage_project(project_id) or
  (specialist_id = (select auth.uid()) and sbuild_private.can_access_project(project_id))
);

create function public.sbuild_enable_service_project(p_project_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'An active owner must enable service for this project';
  end if;
  if not exists (select 1 from public.sbuild_projects where id = p_project_id) then
    raise check_violation using message = 'Select an existing project for service';
  end if;
  insert into public.sbuild_service_projects(project_id, enabled_by)
  values (p_project_id, actor) on conflict (project_id) do nothing;
  return p_project_id;
end;
$$;

create function public.sbuild_schedule_service_visit(
  p_visit_id uuid, p_project_id uuid, p_specialist_id uuid, p_title text, p_scheduled_on date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  clean_title text := btrim(p_title);
  saved public.sbuild_service_visits%rowtype;
begin
  if actor is null or sbuild_private.can_manage_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'A project manager must schedule the service visit';
  end if;
  if p_visit_id is null or p_specialist_id is null or clean_title is null
    or char_length(clean_title) not between 1 and 150
    or p_scheduled_on is null or not isfinite(p_scheduled_on) then
    raise invalid_parameter_value using message = 'Provide a visit ID, specialist, title and finite date';
  end if;

  select * into saved from public.sbuild_service_visits where id = p_visit_id;
  if not found then
    if not exists (select 1 from public.sbuild_service_projects where project_id = p_project_id) then
      raise check_violation using message = 'Enable service for the selected project before scheduling visits';
    end if;
    if not exists (select 1 from sbuild_private.work_assignment_roster(p_project_id)
      where user_id = p_specialist_id) then
      raise check_violation using message = 'Select an active eligible member of the service project';
    end if;
    insert into public.sbuild_service_visits (id, project_id, specialist_id, title, scheduled_on, created_by)
    values (p_visit_id, p_project_id, p_specialist_id, clean_title, p_scheduled_on, actor)
      on conflict (id) do nothing;
    select * into strict saved from public.sbuild_service_visits where id = p_visit_id;
  end if;
  if (saved.project_id, saved.specialist_id, saved.title, saved.scheduled_on, saved.created_by)
    is distinct from (p_project_id, p_specialist_id, clean_title, p_scheduled_on, actor) then
    raise unique_violation using message = 'This visit ID is already used for a different request';
  end if;
  return saved.id;
end;
$$;

create function public.sbuild_close_service_visit(p_visit_id uuid, p_status text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  visit public.sbuild_service_visits%rowtype;
begin
  if p_status is null or p_status not in ('completed', 'cancelled') then
    raise invalid_parameter_value using message = 'Select completed or cancelled';
  end if;
  select * into visit from public.sbuild_service_visits
    where id = p_visit_id and sbuild_private.can_manage_project(project_id) for update;
  if actor is null or not found then
    raise insufficient_privilege using message = 'Only a project manager can close this visit';
  end if;
  if visit.status = p_status then return visit.id; end if;
  if visit.status <> 'scheduled' then
    raise check_violation using message = 'A final service visit cannot change status';
  end if;
  update public.sbuild_service_visits set status = p_status, closed_by = actor, closed_at = statement_timestamp()
    where id = p_visit_id;
  return visit.id;
end;
$$;

revoke execute on function public.sbuild_enable_service_project(uuid),
  public.sbuild_schedule_service_visit(uuid, uuid, uuid, text, date),
  public.sbuild_close_service_visit(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.sbuild_enable_service_project(uuid),
  public.sbuild_schedule_service_visit(uuid, uuid, uuid, text, date),
  public.sbuild_close_service_visit(uuid, text) to authenticated;

commit;
