-- Owner-only estimate from observed warehouse issues. This is not invoiced revenue.
begin;

create index sbuild_inventory_issue_margin_idx
  on public.sbuild_inventory_movements(project_id, created_at)
  where kind = 'issue';

create function public.sbuild_material_issue_margin(p_project_id uuid, p_start date, p_end date)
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
    with issues as (
      select m.quantity, m.purchase_price, m.customer_price,
        m.quantity < 0 and m.quantity > '-Infinity'::numeric
          and m.purchase_price > 0 and m.purchase_price < 'Infinity'::numeric
          and m.customer_price > 0 and m.customer_price < 'Infinity'::numeric as priced
      from public.sbuild_inventory_movements m
      where m.project_id = p_project_id and m.kind = 'issue'
        and m.created_at >= (p_start::timestamp at time zone 'Europe/Kyiv')
        and m.created_at < ((p_end + 1)::timestamp at time zone 'Europe/Kyiv')
    ), amounts as (
      select case when priced then round(-quantity * purchase_price * 100) end as cost,
        case when priced then round(-quantity * customer_price * 100) end as customer_value
      from issues
    )
    select count(cost), count(*) - count(cost), coalesce(sum(cost), 0)::text,
      coalesce(sum(customer_value), 0)::text, coalesce(sum(customer_value - cost), 0)::text
    from amounts;
  -- Legacy forms saved blank prices as zero. Treat those issues as incomplete,
  -- including the cases where a zero actually meant a complimentary item.
end;
$$;

revoke execute on function public.sbuild_material_issue_margin(uuid, date, date)
from public, anon, authenticated, service_role;
grant execute on function public.sbuild_material_issue_margin(uuid, date, date) to authenticated;

commit;
