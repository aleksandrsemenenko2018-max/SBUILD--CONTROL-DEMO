-- Read-only worker-cost evidence from approved estimate items and exact approved reports.
begin;
create function public.sbuild_owner_estimate_worker_plan_fact(
 p_project_id uuid,p_after_id uuid default null,p_limit integer default 50
) returns table(estimate_item_id uuid,description text,unit text,currency text,
 planned_quantity numeric,actual_quantity numeric,planned_worker_cents text,actual_worker_cents text,
 actual_incomplete boolean,approved_report_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_project_id is null or p_limit is null or p_limit not between 1 and 50 then raise invalid_parameter_value; end if;
 return query
 with page as (
  select item.id,item.description,item.unit,item.quantity,fixed.worker_rate
  from public.sbuild_estimate_items item join public.sbuild_estimate_fixed_worker_rates fixed
   on fixed.estimate_item_id=item.id and fixed.project_id=item.project_id
  where item.project_id=p_project_id and item.status::text='approved'
   and item.quantity>0 and item.quantity<'Infinity'::numeric and (p_after_id is null or item.id>p_after_id)
  order by item.id limit p_limit
 )
 select page.id,page.description::text,page.unit::text,'UAH'::text,page.quantity,
  coalesce(actual.quantity,0),round(page.quantity*page.worker_rate*100)::text,
  case when actual.incomplete then null else coalesce(actual.worker_cents,0)::text end,
  coalesce(actual.incomplete,false),actual.report_count
 from page cross join lateral (
  select sum(linked.quantity) filter(where linked.quantity>0 and linked.quantity<'Infinity'::numeric) as quantity,
    count(*) as report_count,bool_or(linked.complete is distinct from true) as incomplete,
    sum(round(linked.quantity*linked.worker_rate*100)) filter(where linked.complete) as worker_cents
  from (
    select r.quantity,r.worker_rate,
      r.quantity>0 and r.quantity<'Infinity'::numeric and r.worker_rate>=0 and r.worker_rate<'Infinity'::numeric as complete
    from public.sbuild_work_reports r
    where r.estimate_item_id=page.id and r.project_id=p_project_id and r.status='owner_approved'
  ) linked
 ) actual
 order by page.id;
end;
$$;
revoke execute on function public.sbuild_owner_estimate_worker_plan_fact(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_owner_estimate_worker_plan_fact(uuid,uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
