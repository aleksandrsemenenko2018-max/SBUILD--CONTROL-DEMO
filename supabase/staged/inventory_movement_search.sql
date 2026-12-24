-- Requires warehouse movement grants and existing project row policies.
-- Shares the (project_id,created_at,id) index from warehouse_private_price_history.sql.
begin;
create function public.sbuild_find_inventory_movements(
 p_project_id uuid,p_start date,p_end date,p_limit integer default 30,
 p_before_created_at timestamptz default null,p_before_id uuid default null,
 p_search text default '',p_kind text default '',p_order text default 'latest'
) returns table(
 id uuid,project_id uuid,zone_id uuid,request_id uuid,material_name text,unit text,
 quantity numeric,kind text,transfer_group uuid,created_at timestamptz
) language plpgsql stable security invoker set search_path = '' as $$
begin
 if p_project_id is null or p_start is null or p_end is null or p_start<date '0001-01-01'
   or p_end>date '9999-12-31' or p_end<p_start or p_limit is null or p_limit not between 1 and 100
   or (p_before_created_at is null)<>(p_before_id is null)
   or (p_before_created_at is not null and not isfinite(p_before_created_at))
   or p_search is null or char_length(p_search)>100
   or p_kind is null or p_kind not in ('','receipt','issue','return','transfer_in','transfer_out','writeoff','adjustment')
   or p_order is null or p_order not in ('latest','oldest') then
   raise invalid_parameter_value using message='Supply a project, a finite date range and a valid cursor';
 end if;
 if p_end-p_start>366 then raise invalid_parameter_value using message='Narrow the search to one year'; end if;
 return query select movement.id,movement.project_id,movement.zone_id,movement.request_id,
   movement.material_name,movement.unit,movement.quantity,movement.kind::text,movement.transfer_group,movement.created_at
 from public.sbuild_inventory_movements movement
 where movement.project_id=p_project_id
   and movement.created_at >= (p_start::timestamp at time zone 'Europe/Kyiv')
   and movement.created_at < ((p_end+1)::timestamp at time zone 'Europe/Kyiv')
   and (p_kind='' or movement.kind::text=p_kind)
   and (btrim(p_search)='' or strpos(lower(movement.material_name),lower(btrim(p_search)))>0)
   and (p_before_id is null
     or (p_order='latest' and (movement.created_at,movement.id)<(p_before_created_at,p_before_id))
     or (p_order='oldest' and (movement.created_at,movement.id)>(p_before_created_at,p_before_id)))
 order by case when p_order='oldest' then movement.created_at end asc,
   case when p_order='oldest' then movement.id end asc,
   movement.created_at desc,movement.id desc limit p_limit;
end;
$$;
revoke execute on function public.sbuild_find_inventory_movements(uuid,date,date,integer,timestamptz,uuid,text,text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_find_inventory_movements(uuid,date,date,integer,timestamptz,uuid,text,text,text)
 to authenticated;
notify pgrst,'reload schema';
commit;
