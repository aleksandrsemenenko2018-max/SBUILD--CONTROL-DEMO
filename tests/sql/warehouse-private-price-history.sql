-- Run with the disposable material-margin and warehouse movement fixtures.
begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000914','Active project foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000914');
insert into public.sbuild_inventory_movements
 (id,project_id,kind,material_name,unit,quantity,purchase_price,customer_price,created_at)
values
 ('00000000-0000-4000-8000-000000000951','00000000-0000-4000-8000-000000000901','issue','Adhesive','kg',-4,24.35,39.10,'2026-01-10 12:00:00+00'),
 ('00000000-0000-4000-8000-000000000952','00000000-0000-4000-8000-000000000901','receipt','Adhesive','kg',10,31.00,null,'2026-01-10 12:00:00+00'),
 ('00000000-0000-4000-8000-000000000953','00000000-0000-4000-8000-000000000902','issue','Different site','kg',-3,87.34,108.65,'2026-01-10 12:00:01+00');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000901';
  newest record;
  next_row record;
begin
  select * into strict newest from public.sbuild_owner_inventory_price_history(project,p_limit => 1);
  assert newest.id = '00000000-0000-4000-8000-000000000952'::uuid and newest.customer_price is null;
  select * into strict next_row from public.sbuild_owner_inventory_price_history(project,newest.created_at,newest.id,1);
  assert next_row.id = '00000000-0000-4000-8000-000000000951'::uuid and next_row.quantity = -4
    and next_row.purchase_price = 24.35 and next_row.customer_price = 39.10;
  assert not exists (select 1 from public.sbuild_owner_inventory_price_history(project,next_row.created_at,next_row.id,1));
  assert (select count(*) from public.sbuild_owner_inventory_price_history(project)) = 2;
  assert not exists (select 1 from public.sbuild_owner_inventory_price_history(project) where project_id <> project);
  begin
    perform public.sbuild_owner_inventory_price_history(project,p_limit => 101);
    raise exception 'Warehouse price history accepted an unbounded request';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_owner_inventory_price_history(project,p_before_id => newest.id);
    raise exception 'Warehouse price history accepted a partial page cursor';
  exception when invalid_parameter_value then null; end;
end;
$$;

do $$
declare
  actor uuid;
begin
  foreach actor in array array['00000000-0000-4000-8000-000000000912',
    '00000000-0000-4000-8000-000000000913','00000000-0000-4000-8000-000000000914']::uuid[] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    begin
      perform public.sbuild_owner_inventory_price_history('00000000-0000-4000-8000-000000000901');
      raise exception 'A nonowner or inactive profile read per-movement warehouse prices';
    exception when insufficient_privilege then null; end;
    begin
      perform purchase_price,customer_price from public.sbuild_inventory_movements;
      raise exception 'The new RPC restored direct price column grants';
    exception when insufficient_privilege then null; end;
  end loop;
end;
$$;
rollback;
