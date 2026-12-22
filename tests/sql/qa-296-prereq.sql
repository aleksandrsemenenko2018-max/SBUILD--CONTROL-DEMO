-- Disposable local database only. Existing S-BUILD tables are never replaced.
begin;
do $$
begin
  if to_regclass('public.sbuild_projects') is not null or to_regnamespace('auth') is not null then
    raise exception 'Use an empty disposable Postgres database';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
end;
$$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
create schema sbuild_private;
grant usage on schema sbuild_private to authenticated;
create table public.sbuild_profiles (user_id uuid primary key, full_name text, role text not null, active boolean not null);
create table public.sbuild_projects (id uuid primary key);
create table public.sbuild_project_members (
  project_id uuid references public.sbuild_projects(id),
  user_id uuid references public.sbuild_profiles(user_id),
  primary key (project_id, user_id)
);
create table public.sbuild_zones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.sbuild_projects(id),
  name text,
  parent_id uuid references public.sbuild_zones(id)
);
create table public.sbuild_work_reports (
  id uuid primary key,
  zone_id uuid references public.sbuild_zones(id),
  project_id uuid references public.sbuild_projects(id),
  worker_id uuid references public.sbuild_profiles(user_id),
  status text not null
);
create function sbuild_private.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sbuild_profiles p where p.user_id = (select auth.uid()) and p.active
    and (p.role = 'owner' or exists (
      select 1 from public.sbuild_project_members m where m.project_id = pid and m.user_id = p.user_id
    )))
$$;
create function sbuild_private.can_manage_project(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sbuild_profiles p where p.user_id = (select auth.uid()) and p.active
    and (p.role = 'owner' or (p.role = 'foreman' and exists (
      select 1 from public.sbuild_project_members m where m.project_id = pid and m.user_id = p.user_id
    ))))
$$;
alter table public.sbuild_zones enable row level security;
grant select, insert, update on public.sbuild_zones to authenticated;
create policy zone_read on public.sbuild_zones for select to authenticated
  using (sbuild_private.can_access_project(project_id));
create policy zone_manage on public.sbuild_zones for all to authenticated
  using (sbuild_private.can_manage_project(project_id))
  with check (sbuild_private.can_manage_project(project_id));
commit;

-- Only the disposable test schema from work-assignments-fixture.sql is extended.
begin;
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role bypassrls;
  end if;
end;
$$;
create function sbuild_private.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sbuild_profiles
    where user_id = (select auth.uid()) and role = 'owner' and active
  )
$$;
alter table public.sbuild_projects
  add column name text not null,
  add column status text not null;
alter table public.sbuild_work_reports
  add column work_date date not null,
  add column description text not null,
  add column quantity numeric not null,
  add column unit text not null,
  add column worker_rate numeric not null,
  add column client_rate numeric;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000911', 'Active owner', 'owner', true),
 ('00000000-0000-4000-8000-000000000912', 'Worker', 'worker', true),
 ('00000000-0000-4000-8000-000000000913', 'Inactive owner', 'owner', false);
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000000901', 'Main project', 'active'),
 ('00000000-0000-4000-8000-000000000902', 'Other project', 'active'),
 ('00000000-0000-4000-8000-000000000903', 'Closed project', 'completed');
insert into public.sbuild_zones (id, project_id, name, parent_id) values
 ('00000000-0000-4000-8000-000000000921', '00000000-0000-4000-8000-000000000901', 'Floor 1', null),
 ('00000000-0000-4000-8000-000000000922', '00000000-0000-4000-8000-000000000901', 'Room A', '00000000-0000-4000-8000-000000000921'),
 ('00000000-0000-4000-8000-000000000923', '00000000-0000-4000-8000-000000000902', 'Other project private zone', null);
insert into public.sbuild_work_reports values
 ('00000000-0000-4000-8000-000000000931', '00000000-0000-4000-8000-000000000922', '00000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000912', 'owner_approved', '2025-12-29', 'Approved work', 1.235, 'm²', 999999, 1),
 ('00000000-0000-4000-8000-000000000932', '00000000-0000-4000-8000-000000000923', '00000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000912', 'owner_approved', '2026-01-04', 'Approved without price', 2, 'm²', 999999, null),
 ('00000000-0000-4000-8000-000000000933', null, '00000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000912', 'foreman_approved', '2025-12-30', 'Not yet approved by owner', 3, 'h', 999999, 10),
 ('00000000-0000-4000-8000-000000000934', null, '00000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000912', 'owner_approved', '2026-01-05', 'Next week', 4, 'h', 999999, 10),
 ('00000000-0000-4000-8000-000000000935', null, '00000000-0000-4000-8000-000000000902', '00000000-0000-4000-8000-000000000912', 'owner_approved', '2025-12-29', 'Other project work', 0, 'h', 999999, 10);
commit;

-- Subset of weekly_payroll_review.sql used by the isolated snapshot fixture.
create table sbuild_private.payroll_project_access (
  project_id uuid not null references public.sbuild_projects(id),
  user_id uuid not null references public.sbuild_profiles(user_id),
  duty text not null check (duty in ('accountant', 'approver')),
  primary key (project_id, user_id)
);
create function sbuild_private.payroll_duty(pid uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select case when profile.role = 'owner' then 'director' else access.duty end
  from public.sbuild_profiles profile
  left join sbuild_private.payroll_project_access access
    on access.project_id = pid and access.user_id = profile.user_id
  where profile.user_id = (select auth.uid()) and profile.active
    and (profile.role = 'owner' or exists (
      select 1 from public.sbuild_project_members member
      where member.project_id = pid and member.user_id = profile.user_id
    ))
$$;
create table public.sbuild_work_photos (
  report_id uuid not null references public.sbuild_work_reports(id),
  project_id uuid not null references public.sbuild_projects(id),
  stage text not null,
  storage_path text not null
);

-- Apply only in a disposable S-BUILD database until reviewed.
begin;
create table public.sbuild_client_report_snapshots (
  project_id uuid not null references public.sbuild_projects(id),
  week_start date not null check (extract(isodow from week_start) = 1),
  generated_at timestamptz not null default statement_timestamp(),
  report jsonb not null check (
    jsonb_typeof(report) = 'object'
    and ((report ->> 'knownTotal')::numeric between 0 and 9007199254740991) is true
  ),
  primary key (project_id, week_start)
);
alter table public.sbuild_client_report_snapshots enable row level security;
revoke all on public.sbuild_client_report_snapshots from public, anon, authenticated, service_role;
grant select on public.sbuild_client_report_snapshots to authenticated;
create policy client_report_owner_read on public.sbuild_client_report_snapshots
  for select to authenticated using ((select sbuild_private.is_owner()));
create function sbuild_private.last_completed_client_report_week(p_instant timestamptz, p_time_zone text)
returns date language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_instant is null or not isfinite(p_instant) or p_time_zone is null
    or p_time_zone not in ('Europe/Kyiv', 'UTC') then
    raise invalid_parameter_value using message = 'A finite instant and Europe/Kyiv or UTC time zone are required';
  end if;
  return date_trunc('week', p_instant at time zone p_time_zone)::date - 7;
end;
$$;
revoke execute on function sbuild_private.last_completed_client_report_week(timestamptz, text)
  from public, anon, authenticated, service_role;
create function public.sbuild_capture_client_report_week(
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
  with recursive targets as materialized (
    select p.id, p.name from public.sbuild_projects p
    where (p_project_id is null and p.status = 'active' or p.id = p_project_id)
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
  order by p.id
  on conflict (project_id, week_start) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
revoke execute on function public.sbuild_capture_client_report_week(date, uuid, text) from public, anon, authenticated;
grant execute on function public.sbuild_capture_client_report_week(date, uuid, text) to service_role;
commit;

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
  order by p.id
  on conflict (project_id, week_start) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
commit;

-- An additive snapshot for operation publications. Historical headings are never backfilled.
begin;
create table sbuild_private.client_operation_period_headings (
  project_id uuid not null references public.sbuild_projects(id),
  period_start date not null,
  period_end date not null,
  project_name text not null check (btrim(project_name) <> ''),
  primary key (project_id, period_start, period_end)
);
create table sbuild_private.client_operation_zone_headings (
  operation_id uuid primary key references sbuild_private.client_operation_publications(operation_id),
  zone_label text not null check (btrim(zone_label) <> '')
);
alter table sbuild_private.client_operation_period_headings enable row level security;
alter table sbuild_private.client_operation_zone_headings enable row level security;
revoke all on sbuild_private.client_operation_period_headings, sbuild_private.client_operation_zone_headings
from public, anon, authenticated, service_role;
create function sbuild_private.capture_client_operation_headings()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_project uuid;
  target_zone uuid;
  current_project_name text;
  current_zone_label text;
begin
  select o.project_id, o.zone_id, p.name into strict target_project, target_zone, current_project_name
  from sbuild_private.client_operations o join public.sbuild_projects p on p.id = o.project_id
  where o.id = new.operation_id;
  if exists (
    select 1
    from sbuild_private.client_operation_publications pub
    join sbuild_private.client_operations o on o.id = pub.operation_id
    left join sbuild_private.client_operation_zone_headings h on h.operation_id = pub.operation_id
    where o.project_id = target_project and pub.period_start = new.period_start
      and pub.period_end = new.period_end and pub.operation_id <> new.operation_id and h.operation_id is null
  ) then
    raise check_violation using message = 'The selected period contains a publication without immutable headings';
  end if;
  with recursive zone_path as (
    select z.parent_id, array[z.id] as visited, array[z.name::text] as names
    from public.sbuild_zones z
    where z.id = target_zone and z.project_id = target_project and btrim(z.name) <> ''
    union all
    select z.parent_id, array_append(p.visited, z.id), array_prepend(z.name::text, p.names)
    from zone_path p
    join public.sbuild_zones z on z.id = p.parent_id and z.project_id = target_project
    where z.id <> all(p.visited) and btrim(z.name) <> ''
  )
  select array_to_string(names, ' / ') into current_zone_label
  from zone_path where parent_id is null;
  if current_zone_label is null then
    raise check_violation using message = 'The published operation must have a complete project zone path';
  end if;
  insert into sbuild_private.client_operation_period_headings (project_id, period_start, period_end, project_name)
  values (target_project, new.period_start, new.period_end, current_project_name)
  on conflict (project_id, period_start, period_end) do nothing;
  insert into sbuild_private.client_operation_zone_headings (operation_id, zone_label)
  values (new.operation_id, current_zone_label);
  return null;
end;
$$;
revoke execute on function sbuild_private.capture_client_operation_headings()
from public, anon, authenticated, service_role;
-- Replays use ON CONFLICT DO NOTHING and never run this trigger.
create trigger capture_client_operation_headings after insert on sbuild_private.client_operation_publications
for each row execute function sbuild_private.capture_client_operation_headings();
create function public.sbuild_client_operation_headings(project uuid, start_day date, end_day date)
returns table(operation_id uuid, project_name text, zone_label text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'An owner must read publication headings';
  end if;
  if exists (
    select 1
    from sbuild_private.client_operation_publications pub
    join sbuild_private.client_operations o on o.id = pub.operation_id
    left join sbuild_private.client_operation_period_headings p on p.project_id = o.project_id
      and p.period_start = pub.period_start and p.period_end = pub.period_end
    left join sbuild_private.client_operation_zone_headings z on z.operation_id = pub.operation_id
    where o.project_id = project and pub.period_start = start_day and pub.period_end = end_day
      and (p.project_id is null or z.operation_id is null)
  ) then
    raise check_violation using message = 'The selected period contains a publication without immutable headings';
  end if;
  return query
    select o.id, p.project_name, z.zone_label
    from sbuild_private.client_operation_publications pub
    join sbuild_private.client_operations o on o.id = pub.operation_id
    join sbuild_private.client_operation_period_headings p on p.project_id = o.project_id
      and p.period_start = pub.period_start and p.period_end = pub.period_end
    join sbuild_private.client_operation_zone_headings z on z.operation_id = pub.operation_id
    where o.project_id = project and pub.period_start = start_day and pub.period_end = end_day
    order by o.id;
end;
$$;
revoke execute on function public.sbuild_client_operation_headings(uuid,date,date) from public, anon, service_role;
grant execute on function public.sbuild_client_operation_headings(uuid,date,date) to authenticated;
commit;

-- Opt-in identity for owner-issued reports. No historical backfill or money changes.
begin;
create table sbuild_private.client_report_issues (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  period_start date not null,
  period_end date not null,
  operation_id uuid not null,
  predecessor_id uuid,
  issued_by uuid not null references public.sbuild_profiles(user_id),
  issued_at timestamptz not null default statement_timestamp(),
  unique (project_id,id),
  unique (project_id,operation_id),
  unique (project_id,period_start,period_end),
  foreign key (project_id,period_start,period_end)
    references sbuild_private.client_operation_period_headings(project_id,period_start,period_end),
  foreign key (project_id,predecessor_id)
    references sbuild_private.client_report_issues(project_id,id),
  check (id is distinct from predecessor_id)
);
create table sbuild_private.client_report_issue_cancellations (
  project_id uuid not null,
  report_id uuid not null,
  cancelled_by uuid not null references public.sbuild_profiles(user_id),
  cancelled_at timestamptz not null default statement_timestamp(),
  primary key (project_id,report_id),
  foreign key (project_id,report_id) references sbuild_private.client_report_issues(project_id,id)
);
alter table sbuild_private.client_report_issues enable row level security;
alter table sbuild_private.client_report_issue_cancellations enable row level security;
revoke all on sbuild_private.client_report_issues, sbuild_private.client_report_issue_cancellations
  from public,anon,authenticated,service_role;
create function sbuild_private.reject_client_report_identity_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise check_violation using message = 'Issued report identity history is append-only';
end
$$;
revoke all on function sbuild_private.reject_client_report_identity_change() from public,anon,authenticated,service_role;
create trigger immutable_client_report_issues before update or delete on sbuild_private.client_report_issues
  for each row execute function sbuild_private.reject_client_report_identity_change();
create trigger immutable_client_report_cancellations before update or delete on sbuild_private.client_report_issue_cancellations
  for each row execute function sbuild_private.reject_client_report_identity_change();
create function sbuild_private.sbuild_issue_client_report_identity(
  p_project_id uuid,p_start date,p_end date,p_operation_id uuid,p_predecessor_id uuid,p_confirm_none boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  saved sbuild_private.client_report_issues%rowtype;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can issue a report identity';
  end if;
  if p_operation_id is null or p_confirm_none is distinct from (p_predecessor_id is null) then
    raise check_violation using message = 'Choose an exact prior report or explicitly confirm none';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-report-identity:' || p_project_id::text,0));
  select * into saved from sbuild_private.client_report_issues i
  where i.project_id = p_project_id and i.operation_id = p_operation_id;
  if found then
    if (saved.period_start,saved.period_end,saved.predecessor_id) is distinct from
       (p_start,p_end,p_predecessor_id) then
      raise unique_violation using message = 'Report issue operation cannot be reused with different inputs';
    end if;
    return saved.id;
  end if;
  if not exists (
    select 1 from sbuild_private.client_operation_period_headings h
    where (h.project_id,h.period_start,h.period_end) = (p_project_id,p_start,p_end)
  ) then
    raise check_violation using message = 'An exact published report heading is required';
  end if;
  if p_predecessor_id is not null and not exists (
    select 1 from sbuild_private.client_report_issues i
    where i.project_id = p_project_id and i.id = p_predecessor_id
      and not exists (
        select 1 from sbuild_private.client_report_issue_cancellations c
        where (c.project_id,c.report_id) = (i.project_id,i.id)
      )
  ) then
    raise check_violation using message = 'The selected predecessor is not an available issued report of this project';
  end if;
  insert into sbuild_private.client_report_issues
    (project_id,period_start,period_end,operation_id,predecessor_id,issued_by)
  values (p_project_id,p_start,p_end,p_operation_id,p_predecessor_id,actor)
  returning id into saved.id;
  return saved.id;
end
$$;
create function sbuild_private.sbuild_cancel_client_report_identity(p_project_id uuid,p_report_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can cancel a report identity';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-report-identity:' || p_project_id::text,0));
  if not exists (select 1 from sbuild_private.client_report_issues i
    where (i.project_id,i.id) = (p_project_id,p_report_id)) then
    raise check_violation using message = 'Report identity is unavailable';
  end if;
  insert into sbuild_private.client_report_issue_cancellations(project_id,report_id,cancelled_by)
  values (p_project_id,p_report_id,actor) on conflict (project_id,report_id) do nothing;
  return p_report_id;
end
$$;
create function sbuild_private.sbuild_client_report_predecessor(p_project_id uuid,p_report_id uuid)
returns table(project_id uuid,report_id uuid,status text,predecessor_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can read report identity metadata';
  end if;
  return query select p_project_id,p_report_id,
    case when i.id is null or own_cancel.report_id is not null or prior_cancel.report_id is not null
      then 'unavailable' when i.predecessor_id is null then 'confirmed-none' else 'confirmed-reference' end,
    case when own_cancel.report_id is null and prior_cancel.report_id is null then i.predecessor_id else null end
  from (select 1) anchor
  left join sbuild_private.client_report_issues i on (i.project_id,i.id) = (p_project_id,p_report_id)
  left join sbuild_private.client_report_issue_cancellations own_cancel
    on (own_cancel.project_id,own_cancel.report_id) = (i.project_id,i.id)
  left join sbuild_private.client_report_issue_cancellations prior_cancel
    on (prior_cancel.project_id,prior_cancel.report_id) = (i.project_id,i.predecessor_id);
end
$$;
-- PostgREST exposes public invoker wrappers, not private definer implementations.
create function public.sbuild_issue_client_report_identity(
  p_project_id uuid,p_start date,p_end date,p_operation_id uuid,p_predecessor_id uuid,p_confirm_none boolean
)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.sbuild_issue_client_report_identity($1,$2,$3,$4,$5,$6)
$$;
create function public.sbuild_cancel_client_report_identity(p_project_id uuid,p_report_id uuid)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.sbuild_cancel_client_report_identity($1,$2)
$$;
create function public.sbuild_client_report_predecessor(p_project_id uuid,p_report_id uuid)
returns table(project_id uuid,report_id uuid,status text,predecessor_id uuid)
language sql stable security invoker set search_path = '' as $$
  select * from sbuild_private.sbuild_client_report_predecessor($1,$2)
$$;
revoke all on function sbuild_private.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean),
  sbuild_private.sbuild_cancel_client_report_identity(uuid,uuid),
  sbuild_private.sbuild_client_report_predecessor(uuid,uuid),
  public.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean),
  public.sbuild_cancel_client_report_identity(uuid,uuid),
  public.sbuild_client_report_predecessor(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function sbuild_private.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean),
  sbuild_private.sbuild_cancel_client_report_identity(uuid,uuid),
  sbuild_private.sbuild_client_report_predecessor(uuid,uuid),
  public.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean),
  public.sbuild_cancel_client_report_identity(uuid,uuid),
  public.sbuild_client_report_predecessor(uuid,uuid)
  to authenticated;
notify pgrst,'reload schema';
commit;

create table public.sbuild_expenses (
id uuid primary key, project_id uuid not null references public.sbuild_projects(id),
incurred_on date not null, receipt_path text, description text not null, amount numeric not null);

-- Apply after staged client_report_snapshots.sql, in an isolated database.
begin;
create table public.sbuild_client_report_charges (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  charge_date date not null check (isfinite(charge_date)),
  kind text not null check (kind in ('material', 'other')),
  description text not null check (char_length(btrim(description)) between 1 and 200),
  amount_cents bigint not null check (amount_cents between 1 and 100000000000000),
  approved_by uuid not null default auth.uid() references public.sbuild_profiles(user_id),
  approved_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.sbuild_profiles(user_id),
  check ((revoked_at is null) = (revoked_by is null))
);
create index client_report_charges_active_idx on public.sbuild_client_report_charges (project_id, charge_date, id)
  where revoked_at is null;
alter table public.sbuild_client_report_charges enable row level security;
revoke all on public.sbuild_client_report_charges from public, anon, authenticated, service_role;
grant select on public.sbuild_client_report_charges to authenticated;
grant insert (id, project_id, charge_date, kind, description, amount_cents)
  on public.sbuild_client_report_charges to authenticated;
create policy client_report_charges_read on public.sbuild_client_report_charges
  for select to authenticated using ((select sbuild_private.is_owner()));
create policy client_report_charges_create on public.sbuild_client_report_charges
  for insert to authenticated
  with check ((select sbuild_private.is_owner()) and approved_by = (select auth.uid()));
create function sbuild_private.revoke_client_report_charge(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if sbuild_private.is_owner() is distinct from true or auth.uid() is null then
    raise insufficient_privilege using message = 'Only an active owner may revoke a client charge';
  end if;
  update public.sbuild_client_report_charges set revoked_at = statement_timestamp(), revoked_by = auth.uid()
    where id = p_id and revoked_at is null;
end;
$$;
revoke execute on function sbuild_private.revoke_client_report_charge(uuid) from public, anon, service_role;
grant execute on function sbuild_private.revoke_client_report_charge(uuid) to authenticated;
create function public.sbuild_revoke_client_report_charge(p_id uuid)
returns void language sql security invoker set search_path = '' as $$
  select sbuild_private.revoke_client_report_charge(p_id);
$$;
revoke execute on function public.sbuild_revoke_client_report_charge(uuid) from public, anon, service_role;
grant execute on function public.sbuild_revoke_client_report_charge(uuid) to authenticated;
create function sbuild_private.attach_client_report_charges()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  charges jsonb;
begin
  select jsonb_agg(jsonb_build_object(
    'date', to_char(c.charge_date, 'YYYY-MM-DD'), 'kind', c.kind,
    'description', c.description, 'subtotal', c.amount_cents
  ) order by c.charge_date, c.id)
  into charges from public.sbuild_client_report_charges c
  where c.project_id = new.project_id and c.revoked_at is null
    and c.charge_date between new.week_start and new.week_start + 6;
  if charges is not null then
    new.report := jsonb_set(new.report, '{charges}', charges);
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.attach_client_report_charges() from public, anon, authenticated, service_role;
create trigger attach_client_report_charges before insert on public.sbuild_client_report_snapshots
  for each row execute function sbuild_private.attach_client_report_charges();
commit;

-- Apply after client operation publication and legacy approved charges.
begin;
create table sbuild_private.client_operation_charges (
  charge_id uuid primary key,
  operation_id uuid not null references sbuild_private.client_operation_publications(operation_id),
  charge_date date not null,
  kind text not null,
  description text not null,
  subtotal bigint not null
);
create index client_operation_charges_operation_idx on sbuild_private.client_operation_charges(operation_id);
create table sbuild_private.client_operation_receipts (
  receipt_id uuid primary key,
  operation_id uuid not null references sbuild_private.client_operation_publications(operation_id),
  receipt_date date not null,
  source_path text not null unique,
  reviewed_png bytea not null check (octet_length(reviewed_png) between 57 and 524288)
);
create index client_operation_receipts_operation_idx on sbuild_private.client_operation_receipts(operation_id);
alter table sbuild_private.client_operation_charges enable row level security;
alter table sbuild_private.client_operation_receipts enable row level security;
revoke all on sbuild_private.client_operation_charges, sbuild_private.client_operation_receipts
from public, anon, authenticated, service_role;
create function public.sbuild_publish_client_operation(
  operation uuid, start_day date, end_day date, charge_ids uuid[], p_receipts jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  target_project uuid;
  cutoff date;
  found_charges integer;
  receipt jsonb;
  receipt_id uuid;
  source record;
  encoded text;
  png bytea;
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must publish the operation';
  end if;
  if cardinality(charge_ids) is null or cardinality(charge_ids) > 100
    or jsonb_typeof(p_receipts) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Explicit charge and receipt selections are required';
  end if;
  if jsonb_array_length(p_receipts) > 4 or octet_length(p_receipts::text) > 2800000 then
    raise invalid_parameter_value using message = 'At most four reviewed receipts can be published';
  end if;
  -- Reserve publication before copying sources. A validation or uniqueness failure rolls
  -- the whole statement back, including the reservation. A replay never changes a publication.
  if not public.sbuild_publish_client_operation(operation, start_day, end_day) then
    return false;
  end if;
  select o.project_id, c.start_day into strict target_project, cutoff
  from sbuild_private.client_operations o
  join sbuild_private.client_operation_cutovers c on c.project_id = o.project_id
  where o.id = operation;
  with selected_charges as materialized (
    select c.id, c.charge_date, c.kind, c.description, c.amount_cents
    from public.sbuild_client_report_charges c
    where c.id = any(charge_ids) and c.project_id = target_project and c.revoked_at is null
      and c.charge_date between greatest(start_day, cutoff) and end_day
    order by c.id for update
  )
  insert into sbuild_private.client_operation_charges
    (charge_id, operation_id, charge_date, kind, description, subtotal)
  select id, operation, charge_date, kind, description, amount_cents from selected_charges
  order by id;
  get diagnostics found_charges = row_count;
  if found_charges <> cardinality(charge_ids) then
    raise check_violation using message = 'Only unique approved charges in this project and period can be published';
  end if;
  for receipt in select value from jsonb_array_elements(p_receipts) order by value ->> 'receipt_id' loop
    if jsonb_typeof(receipt) is distinct from 'object' then
      raise invalid_parameter_value using message = 'Select a receipt and a reviewed PNG';
    end if;
    if receipt - 'receipt_id' - 'image_base64' <> '{}'::jsonb
      or jsonb_typeof(receipt -> 'receipt_id') is distinct from 'string'
      or jsonb_typeof(receipt -> 'image_base64') is distinct from 'string'
      or (receipt ->> 'receipt_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise invalid_parameter_value using message = 'Select a receipt and a reviewed PNG';
    end if;
    receipt_id := (receipt ->> 'receipt_id')::uuid;
    encoded := receipt ->> 'image_base64';
    if length(encoded) not between 76 and 699052 or length(encoded) % 4 <> 0
      or encoded !~ '^[A-Za-z0-9+/]+={0,2}$' then
      raise invalid_parameter_value using message = 'Reviewed receipts require PNG Base64 up to 512 KiB';
    end if;
    png := decode(encoded, 'base64');
    if octet_length(png) not between 57 and 524288 then
      raise invalid_parameter_value using message = 'Reviewed receipts require PNG up to 512 KiB';
    end if;
    if substring(png from 1 for 16) <> decode('89504e470d0a1a0a0000000d49484452', 'hex')
      or substring(png from octet_length(png) - 11 for 12) <> decode('0000000049454e44ae426082', 'hex')
      or get_byte(png, 16) <> 0 or get_byte(png, 17) <> 0
      or get_byte(png, 20) <> 0 or get_byte(png, 21) <> 0
      or get_byte(png, 18) * 256 + get_byte(png, 19) not between 1 and 1600
      or get_byte(png, 22) * 256 + get_byte(png, 23) not between 1 and 1600 then
      raise invalid_parameter_value using message = 'Reviewed receipts require a PNG raster up to 1600 × 1600';
    end if;
    select e.incurred_on, e.receipt_path into source
    from public.sbuild_expenses e
    where e.id = receipt_id and e.project_id = target_project
      and e.incurred_on between greatest(start_day, cutoff) and end_day
      and left(e.receipt_path, 37) = target_project::text || '/'
      and substring(e.receipt_path from 38) ~* '^[a-z0-9][a-z0-9._-]*[.](jpe?g|png|webp)$'
    for update;
    if not found then
      raise check_violation using message = 'Only a same-project private receipt in the selected period can be published';
    end if;
    insert into sbuild_private.client_operation_receipts
      (receipt_id, operation_id, receipt_date, source_path, reviewed_png)
    values (receipt_id, operation, source.incurred_on, source.receipt_path, png);
  end loop;
  return true;
end;
$$;
create function public.sbuild_client_operation_charges(project uuid, start_day date, end_day date)
returns table(operation_id uuid, charge_date date, kind text, description text, subtotal text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must read published operation charges';
  end if;
  return query
    select c.operation_id, c.charge_date, c.kind, c.description, c.subtotal::text
    from sbuild_private.client_operation_charges c
    join sbuild_private.client_operation_publications p on p.operation_id = c.operation_id
    join sbuild_private.client_operations o on o.id = p.operation_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
    order by c.charge_date, c.charge_id;
end;
$$;
create function public.sbuild_client_operation_receipt_candidates(project uuid, start_day date, end_day date)
returns table(receipt_id uuid, receipt_date date, storage_path text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An active project owner must review receipt candidates';
  end if;
  if start_day is null or end_day is null or not isfinite(start_day) or not isfinite(end_day)
    or end_day < start_day or end_day > timezone('Europe/Kyiv', statement_timestamp())::date then
    raise invalid_parameter_value using message = 'Provide a valid publication period';
  end if;
  return query
    select e.id, e.incurred_on, e.receipt_path
    from public.sbuild_expenses e
    join sbuild_private.client_operation_cutovers cutoff on cutoff.project_id = e.project_id
    where e.project_id = project and e.incurred_on between greatest($2, cutoff.start_day) and $3
      and left(e.receipt_path, 37) = project::text || '/'
      and substring(e.receipt_path from 38) ~* '^[a-z0-9][a-z0-9._-]*[.](jpe?g|png|webp)$'
      and not exists (select 1 from sbuild_private.client_operation_receipts published
        where published.receipt_id = e.id or published.source_path = e.receipt_path)
    order by e.incurred_on, e.id
    limit 100;
end;
$$;
create function public.sbuild_client_operation_receipts(project uuid, start_day date, end_day date)
returns table(operation_id uuid, receipt_date date, image_base64 text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must read reviewed publication receipts';
  end if;
  return query
    select r.operation_id, r.receipt_date, replace(encode(r.reviewed_png, 'base64'), chr(10),'')
    from sbuild_private.client_operation_receipts r
    join sbuild_private.client_operation_publications p on p.operation_id = r.operation_id
    join sbuild_private.client_operations o on o.id = p.operation_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
    order by r.receipt_date, r.receipt_id;
end;
$$;
revoke execute on function public.sbuild_publish_client_operation(uuid,date,date,uuid[],jsonb),
  public.sbuild_client_operation_charges(uuid,date,date), public.sbuild_client_operation_receipts(uuid,date,date),
  public.sbuild_client_operation_receipt_candidates(uuid,date,date)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_publish_client_operation(uuid,date,date,uuid[],jsonb),
  public.sbuild_client_operation_charges(uuid,date,date), public.sbuild_client_operation_receipts(uuid,date,date),
  public.sbuild_client_operation_receipt_candidates(uuid,date,date)
  to authenticated;
commit;

