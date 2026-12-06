-- Minimal pre-migration warehouse tables and legacy movement RPC for disposable tests only.
create table public.sbuild_material_requests (
    id uuid primary key, project_id uuid not null, zone_id uuid, status text not null
);
create table public.sbuild_inventory_movements (
    id uuid primary key default gen_random_uuid(), project_id uuid, zone_id uuid, request_id uuid,
    material_name text, unit text, quantity numeric, kind text, transfer_group uuid,
    purchase_price numeric, customer_price numeric, created_at timestamptz not null default now()
);
grant select on public.sbuild_inventory_movements to authenticated;
grant select, update on public.sbuild_material_requests to authenticated;
create function public.sbuild_record_inventory(
    uuid, text, text, text, numeric, uuid, uuid, numeric, numeric, text, uuid, text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
    result uuid;
begin
    if $2 in ('issue', 'writeoff', 'transfer') and $5 > coalesce((
        select sum(quantity) from public.sbuild_inventory_movements
        where project_id = $1 and material_name = $3 and unit = $4), 0) then
        raise exception using errcode = '22023', message = 'Insufficient stock';
    end if;
    insert into public.sbuild_inventory_movements(project_id,kind,material_name,unit,quantity,zone_id,request_id,purchase_price,customer_price)
        values ($1,$2,$3,$4,case when $2 = 'receipt' then $5 else -$5 end,$6,$7,$8,$9) returning id into result;
    if $2 = 'transfer' then
        insert into public.sbuild_inventory_movements(project_id,kind,material_name,unit,quantity)
            values ($11,'transfer_in',$3,$4,$5);
    end if;
    return result;
end $$;
