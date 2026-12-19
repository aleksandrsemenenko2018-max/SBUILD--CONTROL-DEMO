-- Project-scoped price history for active owners. General movement grants stay unchanged.
begin;

create index sbuild_inventory_project_price_history_idx
  on public.sbuild_inventory_movements(project_id,created_at desc,id desc);

create function public.sbuild_owner_inventory_price_history(
  p_project_id uuid,p_before_created_at timestamptz default null,p_before_id uuid default null,
  p_limit integer default 50
) returns table (
  id uuid,project_id uuid,zone_id uuid,request_id uuid,material_name text,unit text,quantity numeric,kind text,
  created_at timestamptz,purchase_price numeric,customer_price numeric
) language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only an active owner with project access can read warehouse prices';
  end if;
  if p_project_id is null or p_limit is null or p_limit not between 1 and 100
    or (p_before_created_at is null) <> (p_before_id is null) then
    raise invalid_parameter_value using message = 'Select a project, a complete history cursor and up to 100 movements';
  end if;

  return query
    select movement.id,movement.project_id,movement.zone_id,movement.request_id,
      movement.material_name::text,movement.unit::text,movement.quantity::numeric,movement.kind::text,
      movement.created_at,movement.purchase_price::numeric,movement.customer_price::numeric
    from public.sbuild_inventory_movements movement
    where movement.project_id = p_project_id
      and (p_before_id is null or (movement.created_at,movement.id) < (p_before_created_at,p_before_id))
    order by movement.created_at desc,movement.id desc
    limit p_limit;
end;
$$;

revoke execute on function public.sbuild_owner_inventory_price_history(uuid,timestamptz,uuid,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.sbuild_owner_inventory_price_history(uuid,timestamptz,uuid,integer) to authenticated;

notify pgrst, 'reload schema';
commit;
