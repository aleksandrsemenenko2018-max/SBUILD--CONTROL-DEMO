-- Stage after work_assignments.sql on an isolated environment.
begin;

create table public.sbuild_quality_defects (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  zone_id uuid not null references public.sbuild_zones(id),
  report_id uuid references public.sbuild_work_reports(id),
  opened_by uuid not null references public.sbuild_profiles(user_id),
  title text not null check (char_length(title) between 1 and 150),
  description text not null check (char_length(description) between 1 and 2000),
  assigned_to uuid references public.sbuild_profiles(user_id),
  status text not null default 'opened' check (status in ('opened','assigned','remediated','returned','accepted')),
  resolution text,
  review_note text,
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default statement_timestamp(),
  check ((status = 'opened') = (assigned_to is null))
);
create index sbuild_quality_defects_project_idx on public.sbuild_quality_defects (project_id, status, created_at);
create index sbuild_quality_defects_report_idx on public.sbuild_quality_defects (report_id) where report_id is not null;

create table public.sbuild_quality_defect_events (
  defect_id uuid not null references public.sbuild_quality_defects(id),
  revision integer not null,
  actor_id uuid not null references public.sbuild_profiles(user_id),
  old_status text,
  new_status text not null,
  assigned_to uuid references public.sbuild_profiles(user_id),
  note text,
  created_at timestamptz not null default statement_timestamp(),
  primary key (defect_id, revision)
);

alter table public.sbuild_quality_defects enable row level security;
alter table public.sbuild_quality_defect_events enable row level security;
revoke all on public.sbuild_quality_defects, public.sbuild_quality_defect_events from public, anon, authenticated;
grant select on public.sbuild_quality_defects, public.sbuild_quality_defect_events to authenticated;
create policy quality_defect_read on public.sbuild_quality_defects for select to authenticated using (
  sbuild_private.can_access_project(project_id) and (
    sbuild_private.can_manage_project(project_id)
    or opened_by = (select auth.uid()) or assigned_to = (select auth.uid())
  )
);
create policy quality_defect_history_read on public.sbuild_quality_defect_events for select to authenticated using (
  exists (select 1 from public.sbuild_quality_defects defect where defect.id = defect_id)
);

create function sbuild_private.open_quality_defect(p_defect_id uuid, p_project_id uuid,
  p_zone_id uuid, p_title text, p_description text, p_report_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  title_text text := btrim(coalesce(p_title, ''));
  description_text text := btrim(coalesce(p_description, ''));
begin
  if actor is null or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Project access is required';
  end if;
  if p_defect_id is null or char_length(title_text) not between 1 and 150
    or char_length(description_text) not between 1 and 2000
    or not exists (select 1 from public.sbuild_zones zone where zone.id = p_zone_id and zone.project_id = p_project_id) then
    raise invalid_parameter_value using message = 'Choose the project zone and enter a defect description';
  end if;
  if p_report_id is not null then
    perform 1 from public.sbuild_work_reports report
    where report.id = p_report_id and report.project_id = p_project_id and report.zone_id = p_zone_id
      and (report.worker_id = actor or sbuild_private.can_manage_project(p_project_id))
    for update;
    if not found then
      raise insufficient_privilege using message = 'The linked report is not available for this zone and actor';
    end if;
  end if;

  insert into public.sbuild_quality_defects (id, project_id, zone_id, report_id, opened_by, title, description)
    values (p_defect_id, p_project_id, p_zone_id, p_report_id, actor, title_text, description_text)
  on conflict (id) do nothing;
  if found then
    insert into public.sbuild_quality_defect_events (defect_id, revision, actor_id, new_status)
      values (p_defect_id, 1, actor, 'opened');
  elsif not exists (
    select 1 from public.sbuild_quality_defects defect
    where defect.id = p_defect_id and defect.opened_by = actor and defect.project_id = p_project_id
      and defect.zone_id = p_zone_id and defect.report_id is not distinct from p_report_id
      and defect.title = title_text and defect.description = description_text
  ) then
    raise check_violation using message = 'The request ID does not match this defect';
  end if;
  return p_defect_id;
end;
$$;

create function sbuild_private.update_quality_defect(p_defect_id uuid, p_expected_revision integer,
  action text, p_assigned_to uuid, note_text text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  defect public.sbuild_quality_defects%rowtype;
  manager boolean;
  next_status text;
  next_assignee uuid;
  note_value text := btrim(coalesce(note_text, ''));
begin
  select * into defect from public.sbuild_quality_defects d where d.id = p_defect_id for update;
  if actor is null or not found or sbuild_private.can_access_project(defect.project_id) is distinct from true then
    raise insufficient_privilege using message = 'Defect access is required';
  end if;
  manager := coalesce(sbuild_private.can_manage_project(defect.project_id), false);
  if not manager and defect.assigned_to is distinct from actor then
    raise insufficient_privilege using message = 'A responsible person or project manager is required';
  end if;
  if defect.revision is distinct from p_expected_revision then
    raise serialization_failure using message = 'Reload the defect before applying another change';
  end if;

  next_assignee := defect.assigned_to;
  case action
    when 'assign' then
      if not manager then raise insufficient_privilege using message = 'Project manager required'; end if;
      if defect.status not in ('opened','assigned','returned') then
        raise check_violation using message = 'Assignment is unavailable for the current status';
      end if;
      if not exists (
        select 1 from sbuild_private.work_assignment_roster(defect.project_id) roster
        where roster.user_id = p_assigned_to
      ) then
        raise invalid_parameter_value using message = 'Choose an active responsible project member';
      end if;
      next_status := 'assigned';
      next_assignee := p_assigned_to;
    when 'remediate' then
      if defect.assigned_to is distinct from actor then
        raise insufficient_privilege using message = 'Only the assigned person can report remediation';
      end if;
      if defect.status not in ('assigned','returned') then
        raise check_violation using message = 'Remediation is unavailable for the current status';
      end if;
      next_status := 'remediated';
    when 'accept', 'return' then
      if not manager or defect.assigned_to = actor then
        raise insufficient_privilege using message = 'A project manager independent of remediation must review';
      end if;
      if defect.status <> 'remediated' then
        raise check_violation using message = 'Review requires submitted remediation';
      end if;
      next_status := case when action = 'accept' then 'accepted' else 'returned' end;
    else
      raise invalid_parameter_value using message = 'Unknown quality-defect action';
  end case;
  if action <> 'assign' and char_length(note_value) not between 1 and 2000 then
    raise invalid_parameter_value using message = 'Enter a remediation or review note';
  end if;

  update public.sbuild_quality_defects d
    set status = next_status, assigned_to = next_assignee, revision = defect.revision + 1,
    resolution = case when action = 'assign' then null when action = 'remediate' then note_value else defect.resolution end,
    review_note = case when action in ('accept','return') then note_value else null end
    where d.id = defect.id;
  insert into public.sbuild_quality_defect_events (defect_id, revision, actor_id, old_status, new_status, assigned_to, note)
    values (defect.id, defect.revision + 1, actor, defect.status, next_status, next_assignee, nullif(note_value, ''));
  return defect.revision + 1;
end;
$$;

create function public.sbuild_open_quality_defect(p_defect_id uuid, p_project_id uuid,
  p_zone_id uuid, p_title text, p_description text, p_report_id uuid default null)
returns uuid language sql security invoker set search_path = ''
as $$ select sbuild_private.open_quality_defect(p_defect_id,p_project_id,p_zone_id,p_title,p_description,p_report_id) $$;

create function public.sbuild_assign_quality_defect(p_defect_id uuid,p_expected_revision integer,p_assigned_to uuid)
returns integer language sql security invoker set search_path = ''
as $$ select sbuild_private.update_quality_defect(p_defect_id,p_expected_revision,'assign',p_assigned_to,null) $$;

create function public.sbuild_submit_quality_defect_remediation(p_defect_id uuid,p_expected_revision integer,p_resolution text)
returns integer language sql security invoker set search_path = ''
as $$ select sbuild_private.update_quality_defect(p_defect_id,p_expected_revision,'remediate',null,p_resolution) $$;

create function public.sbuild_review_quality_defect(p_defect_id uuid,p_expected_revision integer,p_accept boolean,p_review_note text)
returns integer language sql security invoker set search_path = ''
as $$ select sbuild_private.update_quality_defect(p_defect_id,p_expected_revision,
  case when p_accept is true then 'accept' when p_accept is false then 'return' end,null,p_review_note) $$;

revoke execute on function sbuild_private.open_quality_defect(uuid,uuid,uuid,text,text,uuid),
  sbuild_private.update_quality_defect(uuid,integer,text,uuid,text),
  public.sbuild_open_quality_defect(uuid,uuid,uuid,text,text,uuid),
  public.sbuild_assign_quality_defect(uuid,integer,uuid), public.sbuild_submit_quality_defect_remediation(uuid,integer,text),
  public.sbuild_review_quality_defect(uuid,integer,boolean,text) from public, anon;
grant execute on function sbuild_private.open_quality_defect(uuid,uuid,uuid,text,text,uuid),
  sbuild_private.update_quality_defect(uuid,integer,text,uuid,text),
  public.sbuild_open_quality_defect(uuid,uuid,uuid,text,text,uuid),
  public.sbuild_assign_quality_defect(uuid,integer,uuid), public.sbuild_submit_quality_defect_remediation(uuid,integer,text),
  public.sbuild_review_quality_defect(uuid,integer,boolean,text) to authenticated;

create function sbuild_private.enforce_report_defect_completion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if row(old.project_id,old.zone_id) is distinct from row(new.project_id,new.zone_id)
    and exists (select 1 from public.sbuild_quality_defects defect where defect.report_id = old.id) then
    raise check_violation using message = 'A report with a registered defect must stay in its original project and zone';
  end if;
  if new.status = 'owner_approved' and old.status is distinct from new.status and exists (
    select 1 from public.sbuild_quality_defects defect where defect.report_id = old.id and defect.status <> 'accepted'
  ) then
    raise check_violation using message = 'Accept all linked defect remediations before final work approval';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_report_defect_completion() from public, anon, authenticated;
create trigger enforce_report_defect_completion before update of status, project_id, zone_id on public.sbuild_work_reports
  for each row execute function sbuild_private.enforce_report_defect_completion();

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.sbuild_quality_defects, public.sbuild_quality_defect_events from service_role;
    revoke execute on function sbuild_private.open_quality_defect(uuid,uuid,uuid,text,text,uuid),
      sbuild_private.update_quality_defect(uuid,integer,text,uuid,text),
      public.sbuild_open_quality_defect(uuid,uuid,uuid,text,text,uuid),
      public.sbuild_assign_quality_defect(uuid,integer,uuid), public.sbuild_submit_quality_defect_remediation(uuid,integer,text),
      public.sbuild_review_quality_defect(uuid,integer,boolean,text) from service_role;
  end if;
end
$$;

notify pgrst, 'reload schema';
commit;
