-- Apply after client_operation_work_types.sql and its publication dependencies.
-- Preserve the current signatures and EXECUTE ACLs. The attachment overload and v2
-- publisher both use the three-argument publication function replaced below.
begin;

-- Refuse an out-of-order install: CREATE OR REPLACE must preserve an existing ACL,
-- never create a new public entry point before its ACL has been staged.
do $$
declare
  signature text;
begin
  foreach signature in array array[
    'sbuild_enable_client_operations(uuid,date)',
    'sbuild_close_client_operation(uuid,uuid,uuid,text,numeric,text,uuid[])',
    'sbuild_client_operation_cutover(uuid)',
    'sbuild_client_operations_for_review(uuid)',
    'sbuild_publish_client_operation(uuid,date,date)',
    'sbuild_publish_client_operation(uuid,date,date,uuid[],jsonb)',
    'sbuild_publish_client_operation_v2(uuid,date,date,uuid[],jsonb,text)',
    'sbuild_client_operation_lines(uuid,date,date)',
    'sbuild_client_operation_photos(uuid,date,date)',
    'sbuild_client_operation_headings(uuid,date,date)',
    'sbuild_client_operation_charges(uuid,date,date)',
    'sbuild_client_operation_receipts(uuid,date,date)',
    'sbuild_client_operation_work_types(uuid,date,date)',
    'sbuild_client_operation_dimensions(uuid,date,date)',
    'sbuild_client_operation_documents(uuid,date,date)'
  ] loop
    if to_regprocedure('public.' || signature) is null then
      raise exception 'Stage the existing publication API before restricting project scope: %',signature;
    end if;
  end loop;
end;
$$;

create or replace function public.sbuild_enable_client_operations(project uuid, monday date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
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

create or replace function public.sbuild_close_client_operation(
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
  if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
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

create or replace function public.sbuild_client_operation_cutover(project uuid)
returns date language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner must read the client operation cutover';
  end if;
  return (select start_day from sbuild_private.client_operation_cutovers where project_id = project);
end;
$$;

create or replace function public.sbuild_client_operations_for_review(project uuid)
returns table(operation_id uuid, zone_id uuid, description text, quantity numeric, unit text,
  subtotal bigint, closed_at timestamptz, reviewed_at timestamptz, published_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.can_access_project(project) is distinct from true
    or (sbuild_private.payroll_duty(project) is distinct from 'accountant'
      and sbuild_private.is_owner() is distinct from true) then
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

create or replace function public.sbuild_publish_client_operation(operation uuid, start_day date, end_day date)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  clearance_day date;
  target_project uuid;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must publish the operation';
  end if;
  if start_day is null or end_day is null or not isfinite(start_day) or not isfinite(end_day)
    or end_day < start_day or end_day > timezone('Europe/Kyiv', statement_timestamp())::date then
    raise invalid_parameter_value using message = 'Provide a valid publication period';
  end if;
  select project_id, timezone('Europe/Kyiv', reviewed_at)::date into target_project, clearance_day
  from sbuild_private.client_operations where id = operation;
  if not found or sbuild_private.can_access_project(target_project) is distinct from true then
    raise insufficient_privilege using message = 'The publication project is unavailable';
  end if;
  if clearance_day is null or clearance_day not between start_day and end_day then
    raise check_violation using message = 'The operation must be financially cleared in the selected period';
  end if;
  insert into sbuild_private.client_operation_publications(operation_id, period_start, period_end, published_by)
  values (operation, start_day, end_day, actor) on conflict (operation_id) do nothing;
  return found;
end;
$$;

create or replace function public.sbuild_client_operation_lines(project uuid, start_day date, end_day date)
returns table(operation_id uuid, zone_id uuid, description text, quantity numeric, unit text, subtotal bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read publication lines';
  end if;
  return query
    select o.id, o.zone_id, o.label, o.quantity, o.unit, o.subtotal
    from sbuild_private.client_operation_publications p
    join sbuild_private.client_operations o on o.id = p.operation_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
    order by o.id;
end;
$$;

create or replace function public.sbuild_client_operation_photos(project uuid, start_day date, end_day date)
returns table(operation_id uuid, report_id uuid, stage text, storage_path text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read publication photos';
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

create or replace function public.sbuild_client_operation_headings(project uuid, start_day date, end_day date)
returns table(operation_id uuid, project_name text, zone_label text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read publication headings';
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

create or replace function public.sbuild_client_operation_charges(project uuid, start_day date, end_day date)
returns table(operation_id uuid, charge_date date, kind text, description text, subtotal text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read published operation charges';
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

create or replace function public.sbuild_client_operation_receipts(project uuid, start_day date, end_day date)
returns table(operation_id uuid, receipt_date date, image_base64 text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read reviewed publication receipts';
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

notify pgrst, 'reload schema';
commit;
