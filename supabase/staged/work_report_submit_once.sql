-- Apply after the report estimate and approval guards. Normal report INSERT still uses its existing RLS.
begin;

alter table public.sbuild_work_reports
  add column submission_id uuid,
  add column submission_position smallint,
  add constraint work_report_submission_position check (
    (submission_id is null and submission_position is null) or
    (submission_id is not null and submission_position is not null and submission_position between 1 and 50)
  );

create table sbuild_private.work_report_receipts (
  actor_id uuid not null,
  submission_id uuid not null,
  submission_position smallint not null,
  project_id uuid not null,
  report_id uuid not null,
  payload_digest bytea not null,
  primary key (actor_id, submission_id, submission_position)
);
alter table sbuild_private.work_report_receipts enable row level security;
revoke all on sbuild_private.work_report_receipts from public, anon, authenticated, service_role;

create function sbuild_private.report_submission_digest(
  zone_id uuid, work_day date, description text, unit text, quantity numeric,
  worker_rate numeric, client_rate numeric, estimate_item_id uuid, catalog_id uuid
) returns bytea language sql immutable security invoker set search_path = '' as $$
  select pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(
    zone_id, work_day - date '2000-01-01', description, unit, pg_catalog.trim_scale(quantity),
    pg_catalog.trim_scale(worker_rate), pg_catalog.trim_scale(client_rate), estimate_item_id, catalog_id
  )::text, 'UTF8'))
$$;

create function sbuild_private.capture_work_report_receipt()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if row(new.submission_id, new.submission_position) is distinct from row(old.submission_id, old.submission_position) then
      raise check_violation using message = 'A work report submission identifier is immutable';
    end if;
    return new;
  end if;
  if new.submission_id is null then
    return new;
  end if;
  if (select auth.uid()) is null or new.worker_id is distinct from (select auth.uid()) or new.status is distinct from 'submitted' then
    raise insufficient_privilege using message = 'Only the submitting author can register a work report receipt';
  end if;
  insert into sbuild_private.work_report_receipts
    (actor_id, submission_id, submission_position, project_id, report_id, payload_digest)
  values (new.worker_id, new.submission_id, new.submission_position, new.project_id, new.id,
    sbuild_private.report_submission_digest(new.zone_id, new.work_date, new.description, new.unit,
      new.quantity, new.worker_rate, new.client_rate, new.estimate_item_id, new.catalog_id));
  return new;
end;
$$;
create trigger capture_work_report_receipt after insert or update of submission_id, submission_position
  on public.sbuild_work_reports for each row execute function sbuild_private.capture_work_report_receipt();

-- This helper can only read the current author's receipt, and returns IDs only on an exact match.
create function sbuild_private.match_work_report_receipt(
  p_project_id uuid, p_submission_id uuid, p_payload_digests bytea[]
) returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  original_ids uuid[];
  original_digests bytea[];
  matches_project boolean;
begin
  if actor is null or p_project_id is null or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Active access to the report project is required';
  end if;
  select array_agg(receipt.report_id order by receipt.submission_position),
    array_agg(receipt.payload_digest order by receipt.submission_position),
    bool_and(receipt.project_id = p_project_id and receipt.submission_position between 1 and cardinality(p_payload_digests))
  into original_ids, original_digests, matches_project
  from sbuild_private.work_report_receipts receipt
  where receipt.actor_id = actor and receipt.submission_id = p_submission_id;
  if original_ids is null then
    return null;
  end if;
  if matches_project is distinct from true or original_digests is distinct from p_payload_digests then
    raise invalid_parameter_value using message = 'Work report submission identifier already used with different data';
  end if;
  return original_ids;
end;
$$;

create function public.sbuild_submit_work_reports_once(
  p_project_id uuid, p_submission_id uuid, p_zone_id uuid, p_work_date date, p_measures jsonb
) returns uuid[] language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  measure jsonb;
  payload_digests bytea[] := array[]::bytea[];
  report_ids uuid[];
  report_zone uuid;
  item record;
begin
  if actor is null or p_project_id is null or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Active access to the report project is required';
  end if;
  if p_submission_id is null or p_work_date is null or not isfinite(p_work_date)
    or jsonb_typeof(p_measures) is distinct from 'array' then
    raise invalid_parameter_value using message = 'A submission identifier, report date and measures are required';
  end if;
  if jsonb_array_length(p_measures) not between 1 and 50 then
    raise invalid_parameter_value using message = 'A report requires one to fifty measures';
  end if;

  for measure in select value from jsonb_array_elements(p_measures) loop
    if jsonb_typeof(measure) is distinct from 'object' then
      raise invalid_parameter_value using message = 'Invalid work report measure';
    end if;
    if (measure - array['description','unit','quantity','worker_rate','client_rate','estimate_item_id','catalog_id']) <> '{}'::jsonb then
      raise invalid_parameter_value using message = 'Unexpected fields in work report measure';
    end if;
    select * into item from jsonb_to_record(measure) as m(description text, unit text, quantity numeric,
      worker_rate numeric, client_rate numeric, estimate_item_id uuid, catalog_id uuid);
    if (length(btrim(item.description)) between 1 and 150) is not true
      or (length(item.unit) between 1 and 30) is not true
      or (item.quantity > 0 and item.quantity < 1000000000 and item.quantity = round(item.quantity, 3)) is not true
      or (item.worker_rate is not null and not (item.worker_rate >= 0 and item.worker_rate < 10000000000
        and item.worker_rate = round(item.worker_rate, 2)))
      or (item.client_rate is not null and not (item.client_rate >= 0 and item.client_rate < 10000000000
        and item.client_rate = round(item.client_rate, 2))) then
      raise invalid_parameter_value using message = 'Invalid work report values';
    end if;
    payload_digests := array_append(payload_digests, sbuild_private.report_submission_digest(
      p_zone_id, p_work_date, btrim(item.description), item.unit, item.quantity,
      item.worker_rate, item.client_rate, item.estimate_item_id, item.catalog_id));
  end loop;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'sbuild:work-report-submission:' || actor::text || ':' || p_submission_id::text, 0));
  report_ids := sbuild_private.match_work_report_receipt(p_project_id, p_submission_id, payload_digests);
  if report_ids is not null then
    return report_ids;
  end if;

  if p_zone_id is not null then
    select zone.id into report_zone from public.sbuild_zones zone
    where zone.id = p_zone_id and zone.project_id = p_project_id;
    if report_zone is null then
      raise insufficient_privilege using message = 'The report zone must belong to the report project';
    end if;
  end if;

  insert into public.sbuild_work_reports
    (id, project_id, zone_id, worker_id, work_date, description, unit, quantity, worker_rate,
      client_rate, estimate_item_id, catalog_id, status, submission_id, submission_position)
  select gen_random_uuid(), p_project_id, p_zone_id, actor, p_work_date, btrim(m.description), m.unit,
    m.quantity, m.worker_rate, m.client_rate, m.estimate_item_id, m.catalog_id, 'submitted', p_submission_id, j.ordinality
  from jsonb_array_elements(p_measures) with ordinality as j(value, ordinality)
  cross join lateral jsonb_to_record(j.value) as m(description text, unit text, quantity numeric,
    worker_rate numeric, client_rate numeric, estimate_item_id uuid, catalog_id uuid);

  -- The receipt records the stored values. A mismatch also rolls back the normal report INSERT.
  report_ids := sbuild_private.match_work_report_receipt(p_project_id, p_submission_id, payload_digests);
  if report_ids is null then
    raise check_violation using message = 'Work report submission receipt was not recorded';
  end if;
  return report_ids;
end;
$$;

create function public.sbuild_work_report_submission_version()
returns integer language sql stable security invoker set search_path = '' as $$ select 1 $$;
revoke execute on function public.sbuild_work_report_submission_version() from public, anon, service_role;
grant execute on function public.sbuild_work_report_submission_version() to authenticated;

revoke execute on function sbuild_private.capture_work_report_receipt() from public, anon, authenticated, service_role;
revoke execute on function sbuild_private.report_submission_digest(uuid,date,text,text,numeric,numeric,numeric,uuid,uuid),
  sbuild_private.match_work_report_receipt(uuid,uuid,bytea[]),
  public.sbuild_submit_work_reports_once(uuid,uuid,uuid,date,jsonb) from public, anon, service_role;
grant execute on function sbuild_private.report_submission_digest(uuid,date,text,text,numeric,numeric,numeric,uuid,uuid),
  sbuild_private.match_work_report_receipt(uuid,uuid,bytea[]),
  public.sbuild_submit_work_reports_once(uuid,uuid,uuid,date,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
