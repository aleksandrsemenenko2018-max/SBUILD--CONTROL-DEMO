-- Optional project-supplied wait durations for individual checklist steps.
begin;

create table public.sbuild_quality_pause_rules (
  checklist_id uuid not null references public.sbuild_quality_checklists(id),
  step_number integer not null check (step_number between 1 and 200),
  duration_seconds integer not null check (duration_seconds > 0),
  pause_kind text not null check (pause_kind in ('drying','technology')),
  project_reference text not null check (char_length(project_reference) between 1 and 500),
  configured_by uuid not null,
  configured_at timestamptz not null default clock_timestamp(),
  primary key(checklist_id,step_number)
);
create table public.sbuild_quality_pause_starts (
  checklist_id uuid not null,
  step_number integer not null,
  started_by uuid not null,
  started_at timestamptz not null default clock_timestamp(),
  primary key(checklist_id,step_number),
  foreign key(checklist_id,step_number) references public.sbuild_quality_pause_rules(checklist_id,step_number)
);

alter table public.sbuild_quality_pause_rules enable row level security;
alter table public.sbuild_quality_pause_starts enable row level security;
revoke all on public.sbuild_quality_pause_rules,public.sbuild_quality_pause_starts from public,anon,authenticated;
grant select on public.sbuild_quality_pause_rules,public.sbuild_quality_pause_starts to authenticated;

create policy quality_pause_rules_read on public.sbuild_quality_pause_rules for select to authenticated
  using (exists (select 1 from public.sbuild_quality_checklists checklist
    where checklist.id = sbuild_quality_pause_rules.checklist_id));
create policy quality_pause_starts_read on public.sbuild_quality_pause_starts for select to authenticated
  using (exists (select 1 from public.sbuild_quality_checklists checklist
    where checklist.id = sbuild_quality_pause_starts.checklist_id));

create table sbuild_private.quality_pause_guards (
  checklist_id uuid primary key references public.sbuild_quality_checklists(id) on delete cascade,
  revision bigint not null
);
alter table sbuild_private.quality_pause_guards enable row level security;
revoke all on sbuild_private.quality_pause_guards from public,anon,authenticated;

create function sbuild_private.advance_quality_pause_guard(target uuid)
returns void language sql security invoker set search_path = '' as $$
  insert into sbuild_private.quality_pause_guards as guard(checklist_id,revision) values (target,1)
  on conflict (checklist_id) do update set revision = guard.revision + 1
$$;
revoke execute on function sbuild_private.advance_quality_pause_guard(uuid) from public,anon,authenticated;

create function public.sbuild_configure_checklist_pause(
  p_checklist_id uuid,p_step_number integer,p_duration_seconds integer,p_pause_kind text,p_project_reference text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  checklist public.sbuild_quality_checklists%rowtype;
  reference text := btrim(p_project_reference,E' \n\r\t');
begin
  select * into checklist from public.sbuild_quality_checklists c
  where c.id = p_checklist_id and actor is not null and sbuild_private.can_manage_project(c.project_id) for update;
  if not found then raise insufficient_privilege using message = 'Only this project’s manager can configure pause checks'; end if;
  if p_step_number is null or p_step_number not between 1 and jsonb_array_length(checklist.items)
    or p_duration_seconds is null or p_duration_seconds <= 0
    or p_pause_kind is null or p_pause_kind not in ('drying','technology')
    or reference is null or char_length(reference) not between 1 and 500 then
    raise invalid_parameter_value using message = 'Enter a checklist step, a positive pause duration and kind and the project specification';
  end if;
  if checklist.status <> 'draft' or checklist.items->(p_step_number - 1)->'done' is distinct from 'false'::jsonb then
    raise check_violation using message = 'Configure a pause check on an unchecked draft step';
  end if;

  perform sbuild_private.advance_quality_pause_guard(p_checklist_id);
  insert into public.sbuild_quality_pause_rules(checklist_id,step_number,duration_seconds,pause_kind,project_reference,configured_by)
    values (p_checklist_id,p_step_number,p_duration_seconds,p_pause_kind,reference,actor)
    on conflict (checklist_id,step_number) do nothing;
  if not found and not exists (select 1 from public.sbuild_quality_pause_rules rule
    where rule.checklist_id = p_checklist_id and rule.step_number = p_step_number
      and rule.duration_seconds=p_duration_seconds and rule.pause_kind=p_pause_kind and rule.project_reference=reference) then
    raise check_violation using message = 'The registered project pause criteria are immutable';
  end if;
  return true;
end;
$$;

create function public.sbuild_start_checklist_pause(p_checklist_id uuid,p_step_number integer)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  checklist public.sbuild_quality_checklists%rowtype;
  started timestamptz;
begin
  select * into checklist from public.sbuild_quality_checklists c
  where c.id=p_checklist_id and actor is not null and sbuild_private.can_access_project(c.project_id)
    and (c.created_by=actor or sbuild_private.can_manage_project(c.project_id)
      or sbuild_private.is_linked_checklist_report_author(c.project_id,c.report_id)) for update;
  if not found then raise insufficient_privilege; end if;
  select started_at into started from public.sbuild_quality_pause_starts
    where checklist_id=p_checklist_id and step_number=p_step_number;
  if found then return started; end if;
  if p_step_number is null or p_step_number not between 1 and jsonb_array_length(checklist.items)
    or checklist.status not in ('draft','returned')
    or checklist.items->(p_step_number - 1)->'done' is distinct from 'false'::jsonb then
    raise check_violation using message = 'Start a pause on an unchecked editable step';
  end if;
  if not exists(select 1 from public.sbuild_quality_pause_rules r
    where r.checklist_id=p_checklist_id and r.step_number=p_step_number) then
    raise check_violation using message = 'Configure the project pause before starting it';
  end if;
  perform sbuild_private.advance_quality_pause_guard(p_checklist_id);
  insert into public.sbuild_quality_pause_starts(checklist_id,step_number,started_by)
  values (p_checklist_id,p_step_number,actor) returning started_at into started;
  return started;
end;
$$;

create function sbuild_private.guard_quality_pause_completion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.items is not distinct from old.items then return new; end if;
  -- A versioned write coordinates new rules/starts with item completion, including stale snapshots.
  perform sbuild_private.advance_quality_pause_guard(new.id);
  if exists (
    select 1 from public.sbuild_quality_pause_rules rule
    left join public.sbuild_quality_pause_starts started using(checklist_id,step_number)
    where rule.checklist_id=new.id and new.items->(rule.step_number - 1)->'done'='true'::jsonb
      and (started.started_at + make_interval(secs=>rule.duration_seconds) <= clock_timestamp()) is distinct from true
  ) then
    raise check_violation using message = 'Complete the checklist step only after the configured pause has elapsed';
  end if;
  return new;
end;
$$;

revoke execute on function sbuild_private.guard_quality_pause_completion() from public,anon,authenticated;
revoke execute on function public.sbuild_configure_checklist_pause(uuid,integer,integer,text,text),
  public.sbuild_start_checklist_pause(uuid,integer) from public,anon;
grant execute on function public.sbuild_configure_checklist_pause(uuid,integer,integer,text,text),
  public.sbuild_start_checklist_pause(uuid,integer) to authenticated;

create trigger zzz_guard_quality_pause_completion before update of items on public.sbuild_quality_checklists
  for each row execute function sbuild_private.guard_quality_pause_completion();

notify pgrst, 'reload schema';
commit;
