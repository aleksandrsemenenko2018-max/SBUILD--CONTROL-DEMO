-- Replace the existing material margin calculation after deploying worker custody.
begin;

create index sbuild_material_worker_consumption_period_idx
  on public.sbuild_material_worker_settlements(issue_id,recorded_at)
  where kind = 'consume';

create or replace function public.sbuild_material_issue_margin(p_project_id uuid, p_start date, p_end date)
returns table (
  priced_issues bigint, unpriced_issues bigint, cost_cents text, customer_value_cents text, margin_cents text
) language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only an active project owner may read material issue prices';
  end if;
  if p_project_id is null or p_start is null or p_end is null
    or not isfinite(p_start) or not isfinite(p_end)
    or p_start < date '2000-01-01' or p_end >= date '9999-12-31'
    or p_end - p_start not between 0 and 365 then
    raise invalid_parameter_value using message = 'Provide a valid date range of at most 366 days';
  end if;

  return query
    with report_period as (
      select p_start::timestamp at time zone 'Europe/Kyiv' as start_at,
        (p_end + 1)::timestamp at time zone 'Europe/Kyiv' as end_at
    ), recognized as (
      -- Preserve the old issue-date rule for movements that have no named worker custody.
      select -m.quantity as quantity,m.purchase_price,m.customer_price
      from public.sbuild_inventory_movements m cross join report_period period
      where m.project_id = p_project_id and m.kind = 'issue'
        and m.created_at >= period.start_at and m.created_at < period.end_at
        and not exists (select 1 from public.sbuild_material_worker_issues i where i.movement_id = m.id)
      union all
      -- Recognize only consumption in this period, priced at the original issue.
      select sum(s.quantity),m.purchase_price,m.customer_price
      from public.sbuild_material_worker_issues i
      join public.sbuild_material_worker_settlements s on s.issue_id = i.movement_id
      join public.sbuild_inventory_movements m on m.id = i.movement_id
      cross join report_period period
      where i.project_id = p_project_id and m.project_id = p_project_id and m.kind = 'issue'
        and s.kind = 'consume' and s.recorded_at >= period.start_at and s.recorded_at < period.end_at
      group by m.id,m.purchase_price,m.customer_price
    ), issues as (
      select r.quantity,r.purchase_price,r.customer_price,
        r.quantity > 0 and r.quantity < 'Infinity'::numeric
          and r.purchase_price > 0 and r.purchase_price < 'Infinity'::numeric
          and r.customer_price > 0 and r.customer_price < 'Infinity'::numeric as priced
      from recognized r
    ), amounts as (
      select case when priced then round(quantity * purchase_price * 100) end as cost,
        case when priced then round(quantity * customer_price * 100) end as customer_value
      from issues
    )
    select count(cost), count(*) - count(cost), coalesce(sum(cost), 0)::text,
      coalesce(sum(customer_value), 0)::text, coalesce(sum(customer_value - cost), 0)::text
    from amounts;
  -- Legacy forms saved blank prices as zero. Treat those issues as incomplete,
  -- including the cases where a zero actually meant a complimentary item.
end;
$$;

notify pgrst, 'reload schema';
commit;
