-- Optional project-supplied thickness criteria for individual checklist steps.
begin;

create table public.sbuild_quality_thickness_rules (
  checklist_id uuid not null references public.sbuild_quality_checklists(id),
  step_number integer not null check (step_number between 1 and 200),
  min_mm numeric not null check (min_mm >= 0 and min_mm <= 1000000),
  max_mm numeric not null check (max_mm >= min_mm and max_mm <= 1000000),
  project_reference text not null check (char_length(project_reference) between 1 and 500),
  configured_by uuid not null,
  configured_at timestamptz not null default clock_timestamp(),
  primary key(checklist_id,step_number)
);
create table public.sbuild_quality_thickness_readings (
  id bigint generated always as identity primary key,
  checklist_id uuid not null,
  step_number integer not null,
  measured_mm numeric not null check (measured_mm >= 0 and measured_mm <= 1000000),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key(checklist_id,step_number) references public.sbuild_quality_thickness_rules(checklist_id,step_number)
);
create index sbuild_quality_thickness_latest_idx
  on public.sbuild_quality_thickness_readings(checklist_id,step_number,id desc);

alter table public.sbuild_quality_thickness_rules enable row level security;
alter table public.sbuild_quality_thickness_readings enable row level security;
revoke all on public.sbuild_quality_thickness_rules,public.sbuild_quality_thickness_readings from public,anon,authenticated;
grant select on public.sbuild_quality_thickness_rules,public.sbuild_quality_thickness_readings to authenticated;

create policy quality_thickness_rules_read on public.sbuild_quality_thickness_rules for select to authenticated
  using (exists (select 1 from public.sbuild_quality_checklists checklist
    where checklist.id = sbuild_quality_thickness_rules.checklist_id));
create policy quality_thickness_readings_read on public.sbuild_quality_thickness_readings for select to authenticated
  using (exists (select 1 from public.sbuild_quality_checklists checklist
    where checklist.id = sbuild_quality_thickness_readings.checklist_id));

create table sbuild_private.quality_thickness_guards (
  checklist_id uuid primary key references public.sbuild_quality_checklists(id) on delete cascade,
  revision bigint not null
);
alter table sbuild_private.quality_thickness_guards enable row level security;
revoke all on sbuild_private.quality_thickness_guards from public,anon,authenticated;

create function sbuild_private.advance_quality_thickness_guard(target uuid)
returns void language sql security invoker set search_path = '' as $$
  insert into sbuild_private.quality_thickness_guards as guard(checklist_id,revision) values (target,1)
  on conflict (checklist_id) do update set revision = guard.revision + 1
$$;
revoke execute on function sbuild_private.advance_quality_thickness_guard(uuid) from public,anon,authenticated;

create function public.sbuild_configure_checklist_thickness(
  p_checklist_id uuid,p_step_number integer,p_min_mm numeric,p_max_mm numeric,p_project_reference text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  checklist public.sbuild_quality_checklists%rowtype;
  reference text := btrim(p_project_reference,E' \n\r\t');
begin
  select * into checklist from public.sbuild_quality_checklists c
  where c.id = p_checklist_id and actor is not null and sbuild_private.can_manage_project(c.project_id) for update;
  if not found then raise insufficient_privilege using message = 'Only this project’s manager can configure thickness checks'; end if;
  if p_step_number is null or p_step_number not between 1 and jsonb_array_length(checklist.items)
    or p_min_mm is null or p_max_mm is null or p_min_mm < 0 or p_max_mm < p_min_mm or p_max_mm > 1000000
    or p_min_mm <> round(p_min_mm,3) or p_max_mm <> round(p_max_mm,3)
    or reference is null or char_length(reference) not between 1 and 500 then
    raise invalid_parameter_value using message = 'Enter a checklist step, valid millimetre bounds and the project specification';
  end if;
  if checklist.status <> 'draft' or checklist.items->(p_step_number - 1)->'done' is distinct from 'false'::jsonb then
    raise check_violation using message = 'Configure a thickness check on an unchecked draft step';
  end if;

  perform sbuild_private.advance_quality_thickness_guard(p_checklist_id);
  insert into public.sbuild_quality_thickness_rules(checklist_id,step_number,min_mm,max_mm,project_reference,configured_by)
    values (p_checklist_id,p_step_number,p_min_mm,p_max_mm,reference,actor)
    on conflict (checklist_id,step_number) do nothing;
  if not found and not exists (select 1 from public.sbuild_quality_thickness_rules rule
    where rule.checklist_id = p_checklist_id and rule.step_number = p_step_number
      and rule.min_mm = p_min_mm and rule.max_mm = p_max_mm and rule.project_reference = reference) then
    raise check_violation using message = 'The registered project thickness criteria are immutable';
  end if;
  return true;
end;
$$;

create function public.sbuild_record_checklist_thickness(p_checklist_id uuid,p_step_number integer,p_measured_mm numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  checklist public.sbuild_quality_checklists%rowtype;
  rule public.sbuild_quality_thickness_rules%rowtype;
begin
  select * into checklist from public.sbuild_quality_checklists c
  where c.id = p_checklist_id and actor is not null and sbuild_private.can_access_project(c.project_id)
    and (c.created_by = actor or sbuild_private.can_manage_project(c.project_id)
      or sbuild_private.is_linked_checklist_report_author(c.project_id,c.report_id)) for update;
  if not found then raise insufficient_privilege using message = 'The checklist is unavailable to this account'; end if;
  if p_step_number is null or p_step_number not between 1 and jsonb_array_length(checklist.items)
    or p_measured_mm is null or p_measured_mm < 0 or p_measured_mm > 1000000 or p_measured_mm <> round(p_measured_mm,3) then
    raise invalid_parameter_value using message = 'Provide a valid thickness measurement in millimetres';
  end if;
  if checklist.status not in ('draft','returned') or checklist.items->(p_step_number - 1)->'done' is distinct from 'false'::jsonb then
    raise check_violation using message = 'Record a reading before completing the draft or returned step';
  end if;

  perform sbuild_private.advance_quality_thickness_guard(p_checklist_id);
  select * into rule from public.sbuild_quality_thickness_rules r
  where r.checklist_id = p_checklist_id and r.step_number = p_step_number;
  if not found then raise check_violation using message = 'A project thickness criterion is required first'; end if;
  insert into public.sbuild_quality_thickness_readings(checklist_id,step_number,measured_mm,recorded_by)
    values (p_checklist_id,p_step_number,p_measured_mm,actor);
  return p_measured_mm between rule.min_mm and rule.max_mm;
end;
$$;

create function sbuild_private.guard_quality_thickness_completion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.items is not distinct from old.items then return new; end if;
  -- A versioned write coordinates new rules/readings with item completion, including stale snapshots.
  perform sbuild_private.advance_quality_thickness_guard(new.id);
  if exists (
    select 1 from public.sbuild_quality_thickness_rules rule
    left join lateral (
      select r.measured_mm from public.sbuild_quality_thickness_readings r
      where r.checklist_id = rule.checklist_id and r.step_number = rule.step_number order by r.id desc limit 1
    ) latest on true
    where rule.checklist_id = new.id and new.items->(rule.step_number - 1)->'done' = 'true'::jsonb
      and (latest.measured_mm between rule.min_mm and rule.max_mm) is distinct from true
  ) then
    raise check_violation using message = 'Complete the thickness check only after an in-range measurement';
  end if;
  return new;
end;
$$;

revoke execute on function sbuild_private.guard_quality_thickness_completion() from public,anon,authenticated;
revoke execute on function public.sbuild_configure_checklist_thickness(uuid,integer,numeric,numeric,text),
  public.sbuild_record_checklist_thickness(uuid,integer,numeric) from public,anon;
grant execute on function public.sbuild_configure_checklist_thickness(uuid,integer,numeric,numeric,text),
  public.sbuild_record_checklist_thickness(uuid,integer,numeric) to authenticated;

create trigger zzz_guard_quality_thickness_completion before update of items on public.sbuild_quality_checklists
  for each row execute function sbuild_private.guard_quality_thickness_completion();

notify pgrst, 'reload schema';
commit;
