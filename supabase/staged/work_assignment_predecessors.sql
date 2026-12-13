-- Dependencies are explicit and independent of hidden-work photo handoffs.
begin;

alter table public.sbuild_work_assignments add column predecessor_assignment_id uuid
  references public.sbuild_work_assignments(id);
create index sbuild_work_assignments_predecessor_idx
  on public.sbuild_work_assignments(predecessor_assignment_id) where predecessor_assignment_id is not null;
grant insert (predecessor_assignment_id),update (predecessor_assignment_id)
  on public.sbuild_work_assignments to authenticated;

create table sbuild_private.work_assignment_graph_guards (
  project_id uuid primary key references public.sbuild_projects(id) on delete cascade,
  revision bigint not null
);
alter table sbuild_private.work_assignment_graph_guards enable row level security;
revoke all on sbuild_private.work_assignment_graph_guards from public,anon,authenticated;

create or replace function sbuild_private.enforce_work_assignment()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  linked_report public.sbuild_work_reports%rowtype;
begin
  if tg_op = 'INSERT' then
    if actor is null or new.assigned_by is distinct from actor
        or not sbuild_private.can_manage_project(new.project_id) then
      raise insufficient_privilege using message = 'Only a project manager can create an assignment';
    end if;
    if new.status <> 'assigned' or new.report_id is not null then
      raise check_violation using message = 'New assignments must start in the assigned state';
    end if;
    if not exists (
      select 1 from public.sbuild_zones z where z.id = new.zone_id and z.project_id = new.project_id
    ) then
      raise check_violation using message = 'The zone must belong to the assignment project';
    end if;
    if not exists (
      select 1 from sbuild_private.work_assignment_roster(new.project_id) p
      where p.user_id = new.assigned_to
    ) then
      raise check_violation using message = 'The assignee must be an active member of the project';
    end if;
    return new;
  end if;

  if row(new.id, new.project_id, new.zone_id, new.assigned_to, new.assigned_by, new.title, new.due_on, new.created_at)
     is distinct from
     row(old.id, old.project_id, old.zone_id, old.assigned_to, old.assigned_by, old.title, old.due_on, old.created_at) then
    raise check_violation using message = 'Assignment details are immutable';
  end if;
  if new.predecessor_assignment_id is distinct from old.predecessor_assignment_id then
    if actor is null or sbuild_private.can_manage_project(old.project_id) is distinct from true then
      raise insufficient_privilege using message = 'Only a project manager can configure a predecessor';
    end if;
    if old.status <> 'assigned' or new.status <> 'assigned' or new.report_id is not null then
      raise check_violation using message = 'A predecessor can only be changed before work starts';
    end if;
    return new;
  end if;

  if new.status = 'cancelled' then
    if not sbuild_private.can_manage_project(old.project_id) then
      raise insufficient_privilege using message = 'Only a project manager can cancel an assignment';
    end if;
    if old.status not in ('assigned', 'in_progress') or new.report_id is not null then
      raise check_violation using message = 'Only unfinished work without a report can be cancelled';
    end if;
    return new;
  end if;
  if actor is null or old.assigned_to is distinct from actor
      or not sbuild_private.can_access_project(old.project_id) then
    raise insufficient_privilege using message = 'Only the assigned project member can report progress';
  end if;
  if old.status = 'assigned' and new.status = 'in_progress' and new.report_id is null then
    return new;
  end if;
  if old.status = 'in_progress' and new.status = 'submitted' then
    select report.* into linked_report
    from public.sbuild_work_reports report
    where report.id = new.report_id for no key update;
    if not found or linked_report.status <> 'submitted'
        or linked_report.project_id is distinct from old.project_id
        or linked_report.zone_id is distinct from old.zone_id
        or linked_report.worker_id is distinct from actor then
      raise check_violation using message = 'Attach your submitted report for this project zone';
    end if;
    return new;
  end if;
  if old.status = 'submitted' and new.status = 'in_progress' and new.report_id is null then
    select report.* into linked_report
    from public.sbuild_work_reports report
    where report.id = old.report_id for no key update;
    if found and linked_report.status = 'returned' then
      return new;
    end if;
  end if;
  raise check_violation using message = 'Invalid assignment status transition';
end;
$$;

create function sbuild_private.enforce_work_assignment_predecessor()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  changes_link boolean;
begin
  if tg_op = 'INSERT' then
    changes_link := new.predecessor_assignment_id is not null;
  else
    changes_link := new.predecessor_assignment_id is distinct from old.predecessor_assignment_id;
  end if;

  if changes_link then
    -- A real row update serializes graph edits and forces stale repeatable-read
    -- transactions to retry, rather than both accepting a mutually dependent path.
    insert into sbuild_private.work_assignment_graph_guards as guard(project_id,revision)
      values (new.project_id,1)
    on conflict (project_id) do update set revision = guard.revision + 1;

    if new.predecessor_assignment_id is not null then
      if new.predecessor_assignment_id = new.id or not exists (
        select 1 from public.sbuild_work_assignments predecessor
        where predecessor.id = new.predecessor_assignment_id and predecessor.project_id = new.project_id
          and predecessor.zone_id = new.zone_id and predecessor.status <> 'cancelled'
      ) then
        raise check_violation using message = 'Choose a different active predecessor in the same project zone';
      end if;
      if exists (
        with recursive ancestors(id,predecessor_id) as (
          select task.id,task.predecessor_assignment_id
          from public.sbuild_work_assignments task where task.id = new.predecessor_assignment_id
          union
          select task.id,task.predecessor_assignment_id
          from public.sbuild_work_assignments task join ancestors ancestor on task.id = ancestor.predecessor_id
        )
        select 1 from ancestors where id = new.id
      ) then
        raise check_violation using message = 'Assignment predecessors cannot contain a cycle';
      end if;
    end if;
  end if;

  if new.predecessor_assignment_id is not null and new.status in ('in_progress','submitted') and not exists (
    select 1 from public.sbuild_work_assignments predecessor
    join public.sbuild_work_reports report on report.id = predecessor.report_id
    where predecessor.id = new.predecessor_assignment_id and predecessor.status = 'submitted'
      and report.status = 'owner_approved'
  ) then
    raise check_violation using message = 'The predecessor must be finally approved before starting or submitting this work';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_work_assignment_predecessor() from public,anon,authenticated;
create trigger zz_enforce_work_assignment_predecessor
  before insert or update of predecessor_assignment_id,status on public.sbuild_work_assignments
  for each row execute function sbuild_private.enforce_work_assignment_predecessor();

notify pgrst, 'reload schema';
commit;
