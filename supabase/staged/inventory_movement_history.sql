-- Requires warehouse movement grants and existing project row policies.
-- Shares the (project_id,created_at,id) index from warehouse_private_price_history.sql.
begin;
create function public.sbuild_inventory_movement_history(
 p_project_id uuid,p_start date,p_end date,p_limit integer default 30,
 p_before_created_at timestamptz default null,p_before_id uuid default null
) returns table(
 id uuid,project_id uuid,zone_id uuid,request_id uuid,material_name text,unit text,
 quantity numeric,kind text,transfer_group uuid,created_at timestamptz
) language plpgsql stable security invoker set search_path = '' as $$
begin
 if p_project_id is null or p_start is null or p_end is null or p_start<date '0001-01-01'
   or p_end>date '9999-12-31' or p_end<p_start or p_limit is null or p_limit not between 1 and 100
   or (p_before_created_at is null)<>(p_before_id is null)
   or (p_before_created_at is not null and not isfinite(p_before_created_at)) then
   raise invalid_parameter_value using message='Supply a project, a finite date range and a valid cursor';
 end if;
 return query select movement.id,movement.project_id,movement.zone_id,movement.request_id,
   movement.material_name,movement.unit,movement.quantity,movement.kind::text,movement.transfer_group,movement.created_at
 from public.sbuild_inventory_movements movement
 where movement.project_id=p_project_id
   and movement.created_at >= (p_start::timestamp at time zone 'Europe/Kyiv')
   and movement.created_at < ((p_end+1)::timestamp at time zone 'Europe/Kyiv')
   and (p_before_id is null or (movement.created_at,movement.id)<(p_before_created_at,p_before_id))
 order by movement.created_at desc,movement.id desc limit p_limit;
end;
$$;
revoke execute on function public.sbuild_inventory_movement_history(uuid,date,date,integer,timestamptz,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_inventory_movement_history(uuid,date,date,integer,timestamptz,uuid)
 to authenticated;
notify pgrst,'reload schema';
commit;
