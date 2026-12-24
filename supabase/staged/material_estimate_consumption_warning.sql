-- Read the verified post-link consumption only. Stock receipts, issues and returns are not actual consumption.
begin;
create function public.sbuild_material_estimate_consumption_warning(p_project_id uuid,p_request_id uuid)
returns table(planned_quantity text,consumed_quantity text,unit text,level text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or sbuild_private.is_owner() is distinct from true
     or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  return query
  select trim_scale(item.quantity)::text,trim_scale(actual.quantity)::text,request_link.unit,
    case when actual.quantity > item.quantity then 'over'
         when actual.quantity * 10 >= item.quantity * 9 then 'near'
         else 'normal' end
  from public.sbuild_material_request_estimate_links request_link
  join public.sbuild_estimate_items item on item.id=request_link.estimate_item_id
    and item.project_id=request_link.project_id and item.zone_id=request_link.zone_id
    and btrim(item.unit)=request_link.unit
  cross join lateral (
    select coalesce(sum(settlement.quantity),0::numeric) as quantity
    from public.sbuild_material_request_estimate_links link
    join public.sbuild_inventory_movements movement on movement.request_id=link.request_id
      and movement.project_id=link.project_id and movement.zone_id=link.zone_id
      and btrim(movement.unit)=link.unit and movement.kind='issue' and movement.created_at>link.linked_at
    join public.sbuild_material_worker_issues issue on issue.movement_id=movement.id
      and issue.project_id=link.project_id and issue.zone_id=link.zone_id and btrim(issue.unit)=link.unit
    join public.sbuild_material_worker_settlements settlement on settlement.issue_id=issue.movement_id
      and settlement.kind='consume'
    where link.project_id=request_link.project_id and link.estimate_item_id=request_link.estimate_item_id
      and link.zone_id=request_link.zone_id and link.unit=request_link.unit
  ) actual
  where request_link.project_id=p_project_id and request_link.request_id=p_request_id
    and item.status::text='approved' and item.quantity>0 and item.quantity<'Infinity'::numeric;
end
$$;
revoke all on function public.sbuild_material_estimate_consumption_warning(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.sbuild_material_estimate_consumption_warning(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
