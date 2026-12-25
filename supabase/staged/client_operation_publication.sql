-- Opt-in separately from the legacy client report schedule. Apply on a disposable database first.
begin;

create table sbuild_private.client_operation_cutovers (
  project_id uuid primary key references public.sbuild_projects(id),
  start_day date not null check (isfinite(start_day) and extract(isodow from start_day) = 1),
  enabled_by uuid not null,
  enabled_at timestamptz not null default statement_timestamp()
);

create table sbuild_private.client_operations (
  id uuid primary key,
  project_id uuid not null references sbuild_private.client_operation_cutovers(project_id),
  zone_id uuid not null references public.sbuild_zones(id),
  label text not null,
  quantity numeric not null check (quantity > 0),
  unit text not null,
  subtotal bigint not null check (subtotal between 0 and 9007199254740991),
  closed_by uuid not null,
  closed_at timestamptz not null default statement_timestamp(),
  reviewed_by uuid check (reviewed_by <> closed_by),
  reviewed_at timestamptz,
  check ((reviewed_by is null) = (reviewed_at is null))
);

create table sbuild_private.client_operation_components (
  report_id uuid primary key references public.sbuild_work_reports(id),
  operation_id uuid not null references sbuild_private.client_operations(id)
);
create index client_operation_components_operation_idx
  on sbuild_private.client_operation_components(operation_id);

create table sbuild_private.client_operation_publications (
  operation_id uuid primary key references sbuild_private.client_operations(id),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  published_by uuid not null,
  published_at timestamptz not null default statement_timestamp()
);

alter table sbuild_private.client_operation_cutovers enable row level security;
alter table sbuild_private.client_operations enable row level security;
alter table sbuild_private.client_operation_components enable row level security;
alter table sbuild_private.client_operation_publications enable row level security;
revoke all on sbuild_private.client_operation_cutovers, sbuild_private.client_operations,
  sbuild_private.client_operation_components, sbuild_private.client_operation_publications
from public, anon, authenticated, service_role;

create function sbuild_private.protect_client_operation_component()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.id, new.project_id, new.zone_id, new.status, new.worker_id, new.work_date,
      new.description, new.quantity, new.unit, new.client_rate)
    is distinct from (old.id, old.project_id, old.zone_id, old.status, old.worker_id, old.work_date,
      old.description, old.quantity, old.unit, old.client_rate)
    and exists (select 1 from sbuild_private.client_operation_components where report_id = old.id) then
    raise check_violation using message = 'A closed client operation component cannot be changed';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.protect_client_operation_component()
from public, anon, authenticated, service_role;
create trigger protect_client_operation_component before update on public.sbuild_work_reports
for each row execute function sbuild_private.protect_client_operation_component();

create function public.sbuild_enable_client_operations(project uuid, monday date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'An owner must enable client operations';
  end if;
  if monday is null or not isfinite(monday) or extract(isodow from monday) <> 1 then
    raise invalid_parameter_value using message = 'Select a finite Monday for the cutover';
  end if;
  -- Serialize with legacy snapshot generation before looking for existing published history.
  lock table public.sbuild_client_report_snapshots in share row exclusive mode;
  if exists (select 1 from public.sbuild_client_report_snapshots
    where project_id = project and week_start >= monday) then
    raise check_violation using message = 'The cutoff must follow the last legacy snapshot';
  end if;
  insert into sbuild_private.client_operation_cutovers(project_id, start_day, enabled_by)
  values (project, monday, (select auth.uid()))
  on conflict (project_id) do nothing;
  if not exists (select 1 from sbuild_private.client_operation_cutovers
    where project_id = project and start_day = monday) then
    raise check_violation using message = 'Client operation cutover is immutable';
  end if;
end;
$$;

create function public.sbuild_close_client_operation(
  operation uuid, project uuid, zone uuid, description text,
  expected_quantity numeric, expected_unit text, report_ids uuid[]
) returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  cutoff date;
  found_count integer;
  actual_quantity numeric;
  client_subtotal numeric;
  valid_components boolean;
begin
  if actor is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'An owner must close the operation';
  end if;
  if operation is null or project is null or zone is null
    or description is null or char_length(btrim(description)) not between 1 and 250
    or expected_quantity is null or not (expected_quantity > 0 and expected_quantity < 'Infinity'::numeric)
    or expected_unit is null or char_length(btrim(expected_unit)) not between 1 and 30
    or cardinality(report_ids) is null or cardinality(report_ids) not between 1 and 500 then
    raise invalid_parameter_value using message = 'Provide the operation, zone, expected volume, and explicit component IDs';
  end if;
  select start_day into cutoff from sbuild_private.client_operation_cutovers where project_id = project;
  if cutoff is null or not exists (
    select 1 from public.sbuild_zones where id = zone and project_id = project
  ) then
    raise check_violation using message = 'An enabled project and its own zone are required';
  end if;
  with components as materialized (
    select r.* from public.sbuild_work_reports r where r.id = any(report_ids)
    order by r.id for update
  )
  select count(*), sum(r.quantity), sum(round(r.quantity * r.client_rate * 100)),
    bool_and((r.project_id = project and r.zone_id = zone and r.status = 'owner_approved'
      and r.worker_id <> actor and isfinite(r.work_date) and r.work_date >= cutoff
      and r.work_date <= timezone('Europe/Kyiv', statement_timestamp())::date
      and r.unit = expected_unit and r.quantity > 0 and r.quantity < 'Infinity'::numeric
      and r.client_rate >= 0 and r.client_rate < 'Infinity'::numeric) is true)
  into found_count, actual_quantity, client_subtotal, valid_components
  from components r;
  if found_count <> cardinality(report_ids) or valid_components is not true
    or actual_quantity is distinct from expected_quantity or client_subtotal is null
    or client_subtotal not between 0 and 9007199254740991 then
    raise check_violation using message = 'Only complete, priced and finalized components from this zone are eligible';
  end if;
  insert into sbuild_private.client_operations(id, project_id, zone_id, label, quantity, unit, subtotal, closed_by)
  values (operation, project, zone, btrim(description), actual_quantity, expected_unit, client_subtotal::bigint, actor);
  insert into sbuild_private.client_operation_components(report_id, operation_id)
  select report_id, operation from unnest(report_ids) as report_id;
end;
$$;

create function public.sbuild_review_client_operation(operation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  target sbuild_private.client_operations%rowtype;
begin
  select * into target from sbuild_private.client_operations where id = operation for update;
  if actor is null or not found then
    raise insufficient_privilege using message = 'An independent project accountant must review the operation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-payroll-access:' || target.project_id || ':' || actor, 0));
  if actor = target.closed_by
    or sbuild_private.payroll_duty(target.project_id) is distinct from 'accountant'
    or exists (
      select 1 from sbuild_private.client_operation_components c
      join public.sbuild_work_reports r on r.id = c.report_id
      where c.operation_id = operation and r.worker_id = actor
    ) then
    raise insufficient_privilege using message = 'An independent project accountant must review the operation';
  end if;
  update sbuild_private.client_operations set reviewed_by = actor, reviewed_at = statement_timestamp()
  where id = operation and reviewed_at is null;
end;
$$;

create function public.sbuild_publish_client_operation(operation uuid, start_day date, end_day date)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  clearance_day date;
begin
  if actor is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'An owner must publish the operation';
  end if;
  if start_day is null or end_day is null or not isfinite(start_day) or not isfinite(end_day)
    or end_day < start_day or end_day > timezone('Europe/Kyiv', statement_timestamp())::date then
    raise invalid_parameter_value using message = 'Provide a valid publication period';
  end if;
  select timezone('Europe/Kyiv', reviewed_at)::date into clearance_day
  from sbuild_private.client_operations where id = operation;
  if clearance_day is null or clearance_day not between start_day and end_day then
    raise check_violation using message = 'The operation must be financially cleared in the selected period';
  end if;
  insert into sbuild_private.client_operation_publications(operation_id, period_start, period_end, published_by)
  values (operation, start_day, end_day, actor) on conflict (operation_id) do nothing;
  return found;
end;
$$;

create function public.sbuild_client_operation_cutover(project uuid)
returns date language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'An owner must read the client operation cutover';
  end if;
  return (select start_day from sbuild_private.client_operation_cutovers where project_id = project);
end;
$$;

create function public.sbuild_client_operations_for_review(project uuid)
returns table(operation_id uuid, zone_id uuid, description text, quantity numeric, unit text,
  subtotal bigint, closed_at timestamptz, reviewed_at timestamptz, published_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null
    or sbuild_private.payroll_duty(project) is distinct from 'accountant' and not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'Client operation review requires project finance access';
  end if;
  return query
    select o.id, o.zone_id, o.label, o.quantity, o.unit, o.subtotal, o.closed_at, o.reviewed_at, p.published_at
    from sbuild_private.client_operations o
    left join sbuild_private.client_operation_publications p on p.operation_id = o.id
    where o.project_id = project
    order by o.closed_at, o.id;
end;
$$;

create function public.sbuild_client_operation_lines(project uuid, start_day date, end_day date)
returns table(operation_id uuid, zone_id uuid, description text, quantity numeric, unit text, subtotal bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'An owner must read publication lines';
  end if;
  return query
    select o.id, o.zone_id, o.label, o.quantity, o.unit, o.subtotal
    from sbuild_private.client_operation_publications p
    join sbuild_private.client_operations o on o.id = p.operation_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
    order by o.id;
end;
$$;

create function public.sbuild_client_operation_photos(project uuid, start_day date, end_day date)
returns table(operation_id uuid, report_id uuid, stage text, storage_path text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'An owner must read publication photos';
  end if;
  return query
    select o.id, photo.report_id, photo.stage::text, photo.storage_path::text
    from sbuild_private.client_operation_publications p
    join sbuild_private.client_operations o on o.id = p.operation_id
    join sbuild_private.client_operation_components c on c.operation_id = o.id
    join public.sbuild_work_photos photo on photo.report_id = c.report_id and photo.project_id = o.project_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
      and photo.stage::text in ('before','after','hidden_before_close','hidden_recheck')
    order by o.id, photo.report_id, photo.storage_path;
end;
$$;

revoke execute on function public.sbuild_client_operation_photos(uuid,date,date) from public,anon,service_role;
grant execute on function public.sbuild_client_operation_photos(uuid,date,date) to authenticated;

revoke execute on function public.sbuild_enable_client_operations(uuid, date),
  public.sbuild_close_client_operation(uuid, uuid, uuid, text, numeric, text, uuid[]),
  public.sbuild_review_client_operation(uuid), public.sbuild_publish_client_operation(uuid, date, date),
  public.sbuild_client_operation_cutover(uuid), public.sbuild_client_operations_for_review(uuid),
  public.sbuild_client_operation_lines(uuid, date, date) from public, anon, service_role;
grant execute on function public.sbuild_enable_client_operations(uuid, date),
  public.sbuild_close_client_operation(uuid, uuid, uuid, text, numeric, text, uuid[]),
  public.sbuild_review_client_operation(uuid), public.sbuild_publish_client_operation(uuid, date, date),
  public.sbuild_client_operation_cutover(uuid), public.sbuild_client_operations_for_review(uuid),
  public.sbuild_client_operation_lines(uuid, date, date) to authenticated;

-- Preserve historical snapshots and unconverted projects; skip converted project-weeks.
create or replace function public.sbuild_capture_client_report_week(
  p_week_start date default null,
  p_project_id uuid default null,
  p_time_zone text default 'Europe/Kyiv'
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  last_completed date := sbuild_private.last_completed_client_report_week(statement_timestamp(), p_time_zone);
  week_start_date date := coalesce(p_week_start, last_completed);
  week_end_date date;
  inserted bigint;
begin
  if not isfinite(week_start_date) or extract(isodow from week_start_date) <> 1
    or week_start_date > last_completed then
    raise invalid_parameter_value using message = 'A completed ISO week starting on Monday is required';
  end if;
  week_end_date := week_start_date + 6;

  lock table public.sbuild_client_report_snapshots in row exclusive mode;

  with recursive targets as materialized (
    select p.id, p.name from public.sbuild_projects p
    where (p_project_id is null and p.status = 'active' or p.id = p_project_id)
      and not exists (
        select 1 from sbuild_private.client_operation_cutovers c
        where c.project_id = p.id and c.start_day <= week_start_date
      )
      and not exists (
        select 1 from public.sbuild_client_report_snapshots s
        where s.project_id = p.id and s.week_start = week_start_date
      )
  ), approved as materialized (
    select r.id, r.project_id, r.zone_id, r.work_date, r.description, r.quantity, r.unit,
      case when r.quantity >= 0 and r.client_rate >= 0
        and round(r.quantity * r.client_rate * 100) <= 9007199254740991
        then round(r.quantity * r.client_rate * 100)::bigint end as subtotal
    from public.sbuild_work_reports r
    join targets p on p.id = r.project_id
    where r.status = 'owner_approved' and r.work_date between week_start_date and week_end_date
  ), zones_used as (
    select distinct r.project_id, r.zone_id from approved r where r.zone_id is not null
  ), zone_paths(project_id, zone_id, parent_id, visited, names) as (
    select z.project_id, z.id, z.parent_id, array[z.id], array[z.name]
    from zones_used r join public.sbuild_zones z on z.id = r.zone_id and z.project_id = r.project_id
    union all
    select p.project_id, p.zone_id, z.parent_id, array_append(p.visited, z.id), array_prepend(z.name, p.names)
    from zone_paths p join public.sbuild_zones z on z.id = p.parent_id and z.project_id = p.project_id
    where not z.id = any(p.visited)
  ), best_zone_paths as (
    select distinct on (project_id, zone_id) project_id, zone_id, array_to_string(names, ' / ') as label
    from zone_paths order by project_id, zone_id, cardinality(visited) desc
  ), projected as (
    select r.*, coalesce(nullif(z.label, ''), 'Без зони') as zone_name,
      row_number() over (partition by r.project_id order by r.work_date, r.id) as line_order
    from approved r left join best_zone_paths z on z.project_id = r.project_id and z.zone_id = r.zone_id
  ), grouped as (
    select p.project_id, p.zone_name, min(p.line_order) as first_line,
      jsonb_agg(jsonb_build_object(
        'date', to_char(p.work_date, 'YYYY-MM-DD'),
        'description', p.description,
        'quantity', p.quantity::text,
        'unit', p.unit,
        'subtotal', p.subtotal
      ) order by p.line_order) as lines
    from projected p group by p.project_id, p.zone_name
  ), groups as (
    select project_id, jsonb_agg(jsonb_build_array(zone_name, lines) order by first_line) as items
    from grouped group by project_id
  ), totals as (
    select project_id, coalesce(sum(subtotal), 0) as known_total,
      count(*) filter (where subtotal is null) as unpriced
    from projected group by project_id
  )
  insert into public.sbuild_client_report_snapshots (project_id, week_start, report)
  select p.id, week_start_date, jsonb_build_object(
    'project', p.name,
    'period', jsonb_build_object('start', to_char(week_start_date, 'YYYY-MM-DD'), 'end', to_char(week_end_date, 'YYYY-MM-DD')),
    'groups', coalesce(groups.items, '[]'::jsonb),
    'knownTotal', coalesce(totals.known_total, 0),
    'unpricedCount', coalesce(totals.unpriced, 0)
  )
  from targets p
  left join groups on groups.project_id = p.id
  left join totals on totals.project_id = p.id
  where coalesce(totals.unpriced, 0) = 0
  order by p.id
  on conflict (project_id, week_start) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

commit;
