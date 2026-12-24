-- Apply after service_visits.sql. Records factual intervals without payroll effects.
begin;

create table public.sbuild_service_night_intervals (
  id uuid primary key,
  visit_id uuid not null references public.sbuild_service_visits(id),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  local_input_start text not null,
  local_input_end text not null,
  time_zone text not null,
  recorded_by uuid not null references public.sbuild_profiles(user_id),
  recorded_at timestamptz not null default statement_timestamp(),
  check (isfinite(started_at) and isfinite(ended_at) and ended_at > started_at)
);
create index service_night_intervals_visit_idx
  on public.sbuild_service_night_intervals(visit_id, started_at, ended_at);

alter table public.sbuild_service_night_intervals enable row level security;
revoke all on public.sbuild_service_night_intervals from public, anon, authenticated, service_role;
grant select on public.sbuild_service_night_intervals to authenticated;

create policy service_night_intervals_visit_read on public.sbuild_service_night_intervals for select
  to authenticated using (exists (
    select 1 from public.sbuild_service_visits visit where visit.id = visit_id
  ));

create function public.sbuild_record_service_night_interval(
  p_interval_id uuid, p_visit_id uuid, p_started_at text, p_ended_at text, p_time_zone text default 'Europe/Kyiv'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  visit public.sbuild_service_visits%rowtype;
  saved public.sbuild_service_night_intervals%rowtype;
  start_instant timestamptz;
  end_instant timestamptz;
  local_start timestamp;
  local_end timestamp;
  format_pattern constant text :=
    '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?(Z|[+-][0-9]{2}:[0-9]{2})$';
  offset_pattern constant text := '(Z|[+-][0-9]{2}:[0-9]{2})$';
begin
  select * into visit from public.sbuild_service_visits
    where id = p_visit_id and sbuild_private.can_manage_project(project_id) for update;
  if actor is null or not found then
    raise insufficient_privilege using message = 'A project manager must record work for this service visit';
  end if;
  if p_interval_id is null or p_started_at is null or p_started_at !~ format_pattern
    or p_ended_at is null or p_ended_at !~ format_pattern
    or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    raise invalid_parameter_value using message = 'Provide ISO timestamps with explicit offsets and a valid time zone';
  end if;
  begin
    start_instant := p_started_at::timestamptz;
    end_instant := p_ended_at::timestamptz;
    local_start := regexp_replace(p_started_at, offset_pattern, '')::timestamp;
    local_end := regexp_replace(p_ended_at, offset_pattern, '')::timestamp;
  exception when invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value then
    raise invalid_parameter_value using message = 'The night interval timestamps are invalid';
  end;

  if timezone(p_time_zone, start_instant) is distinct from local_start
    or timezone(p_time_zone, end_instant) is distinct from local_end then
    raise check_violation using message = 'The supplied offsets must match the time zone at each timestamp';
  end if;
  if local_end::date - local_start::date <> 1 or end_instant <= start_instant then
    raise check_violation using message = 'Record a positive interval crossing one local midnight';
  end if;

  select * into saved from public.sbuild_service_night_intervals where id = p_interval_id;
  if not found then
    if visit.status = 'cancelled' then
      raise check_violation using message = 'A cancelled service visit cannot receive a new night interval';
    end if;
    -- Holding the visit row lock serializes overlap checks and inserts for its intervals.
    if exists (select 1 from public.sbuild_service_night_intervals existing
      where existing.visit_id = p_visit_id
        and existing.started_at < end_instant and start_instant < existing.ended_at) then
      raise exclusion_violation using message = 'Night intervals for this visit must not overlap';
    end if;
    insert into public.sbuild_service_night_intervals
      (id, visit_id, started_at, ended_at, local_input_start, local_input_end, time_zone, recorded_by)
    values (p_interval_id, p_visit_id, start_instant, end_instant, p_started_at, p_ended_at, p_time_zone, actor)
      on conflict (id) do nothing;
    select * into strict saved from public.sbuild_service_night_intervals where id = p_interval_id;
  end if;
  if (saved.visit_id, saved.local_input_start, saved.local_input_end, saved.time_zone, saved.recorded_by)
    is distinct from (p_visit_id, p_started_at, p_ended_at, p_time_zone, actor) then
    raise unique_violation using message = 'This interval ID is already used with different work details';
  end if;
  return saved.id;
end;
$$;

revoke execute on function public.sbuild_record_service_night_interval(uuid, uuid, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_record_service_night_interval(uuid, uuid, text, text, text)
  to authenticated;

commit;
