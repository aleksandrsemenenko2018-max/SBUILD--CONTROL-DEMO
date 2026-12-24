begin;
-- Explicit ACLs must target the new search RPC without changing the older history RPC.
do $acl$ declare
 search_rpc constant regprocedure := 'public.sbuild_find_inventory_movements(uuid,date,date,integer,timestamptz,uuid,text,text,text)'::regprocedure;
 history_rpc constant regprocedure := 'public.sbuild_inventory_movement_history(uuid,date,date,integer,timestamptz,uuid)'::regprocedure;
 rpc_oid regprocedure;
begin
 assert to_regclass('public.sbuild_inventory_project_price_history_idx') is not null, 'Shared movement history index is missing';
 foreach rpc_oid in array array[search_rpc,history_rpc] loop
   assert has_function_privilege('authenticated',rpc_oid,'EXECUTE'), 'Authenticated movement RPC must be callable';
   assert not has_function_privilege('anon',rpc_oid,'EXECUTE'), 'Anonymous movement RPC execute is forbidden';
   assert not has_function_privilege('service_role',rpc_oid,'EXECUTE'), 'Service role movement RPC execute is forbidden';
   assert not exists(select 1 from pg_catalog.pg_proc p
     cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
     where p.oid=rpc_oid and a.grantee=0 and a.privilege_type='EXECUTE'), 'PUBLIC movement RPC execute is forbidden';
   assert not (select prosecdef from pg_catalog.pg_proc where oid=rpc_oid), 'Movement RPC must remain SECURITY INVOKER';
 end loop;
end $acl$;
grant usage on schema auth to authenticated;
alter table public.sbuild_inventory_movements enable row level security;
create policy fixture_movement_search_project_read on public.sbuild_inventory_movements for select to authenticated using (
 (select auth.uid())='00000000-0000-4000-8000-000000009963'
 and project_id='00000000-0000-4000-8000-000000009962'
);
insert into public.sbuild_inventory_movements(id,project_id,material_name,unit,quantity,kind,purchase_price,customer_price,created_at)
values
 ('00000000-0000-4000-8000-000000009974','00000000-0000-4000-8000-000000009962','Фарба 10%','kg',1,'receipt',99,111,'2026-01-09 22:00Z'),
 ('00000000-0000-4000-8000-000000009975','00000000-0000-4000-8000-000000009962','Фарба 20%','kg',2,'receipt',77,121,'2026-01-09 22:00Z'),
 ('00000000-0000-4000-8000-000000009976','00000000-0000-4000-8000-000000009962','Фарба','kg',1,'issue',77,121,'2026-01-09 23:00Z'),
 ('00000000-0000-4000-8000-000000009977','00000000-0000-4000-8000-000000009969','Фарба 10%','kg',1,'receipt',51,85,'2026-01-10 21:59Z');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009963',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000009962';
 first_row record;
begin
 select * into strict first_row from public.sbuild_find_inventory_movements(project,'2026-01-10','2026-01-10',1,null,null,'  ','receipt','oldest');
 assert first_row.material_name='Фарба 10%';
 assert not (to_jsonb(first_row) ?| array['purchase_price','customer_price','profit']);
 assert (select material_name from public.sbuild_find_inventory_movements(project,'2026-01-10','2026-01-10',1,
   first_row.created_at,first_row.id,'%','receipt','oldest'))='Фарба 20%';
 assert (select material_name from public.sbuild_find_inventory_movements(project,'2026-01-10','2026-01-10',1,null,null,'фарба','issue','latest'))='Фарба';
 assert not exists(select 1 from public.sbuild_find_inventory_movements(project,'2026-01-10','2026-01-10',1,null,null,'%','issue','latest'));
 assert not exists(select 1 from public.sbuild_find_inventory_movements(
   '00000000-0000-4000-8000-000000009969','2026-01-10','2026-01-10',1,null,null,'фарба','receipt','latest'));
 begin
   perform public.sbuild_find_inventory_movements(project,'2026-01-10','2028-01-10',1,null,null,'','receipt','latest');
   raise exception 'Unbounded filtered range accepted';
 exception when invalid_parameter_value then null; end;
end $$;
rollback;
