begin;

-- Finalized work at its recorded worker rate, before brigade allocation or payments.
create function sbuild_private.worker_production_finance(pid uuid, start_day date, end_day date)
returns table (
  project_id uuid, worker_id uuid, full_name text, report_count bigint,
  missing_rate_count bigint, known_gross numeric, production_by_unit jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(sbuild_private.is_owner(), false)
      or not coalesce(sbuild_private.can_access_project(pid), false)
      or not exists (select 1 from public.sbuild_projects project where project.id = pid) then
    raise insufficient_privilege using message = 'An active owner and an accessible project are required';
  end if;
  if start_day is null or end_day is null or not isfinite(start_day)
      or not isfinite(end_day) or end_day < start_day then
    raise invalid_parameter_value using message = 'Enter a finite inclusive production period';
  end if;

  return query
  with finalized as materialized (
    select report.worker_id, report.quantity, report.unit::text as unit, report.worker_rate
    from public.sbuild_work_reports report
    where report.project_id = pid and report.status = 'owner_approved'
      and report.work_date between start_day and end_day
  ), worker_totals as (
    select work.worker_id, count(*) as line_count,
      count(*) filter (where work.worker_rate is null) as missing_rates,
      round(sum(work.quantity * work.worker_rate), 2) as gross
    from finalized work group by work.worker_id
  ), unit_totals as (
    select work.worker_id, work.unit, sum(work.quantity) as quantity
    from finalized work group by work.worker_id, work.unit
  ), production as (
    select units.worker_id,
      jsonb_agg(jsonb_build_object('unit', units.unit, 'quantity', units.quantity) order by units.unit) as quantities
    from unit_totals units group by units.worker_id
  )
  select pid, totals.worker_id, profile.full_name::text, totals.line_count, totals.missing_rates,
    totals.gross, production.quantities
  from worker_totals totals
  left join public.sbuild_profiles profile on profile.user_id = totals.worker_id
  join production on production.worker_id = totals.worker_id
  order by profile.full_name, totals.worker_id;
end
$$;

create function public.sbuild_worker_production_finance(p_project_id uuid, p_start date, p_end date)
returns table (
  project_id uuid, worker_id uuid, full_name text, report_count bigint,
  missing_rate_count bigint, known_gross numeric, production_by_unit jsonb
)
language sql stable security invoker set search_path = '' as $$
  select * from sbuild_private.worker_production_finance(p_project_id,p_start,p_end)
$$;

revoke execute on function sbuild_private.worker_production_finance(uuid,date,date),
  public.sbuild_worker_production_finance(uuid,date,date) from public, anon;
grant execute on function sbuild_private.worker_production_finance(uuid,date,date),
  public.sbuild_worker_production_finance(uuid,date,date) to authenticated;

commit;
