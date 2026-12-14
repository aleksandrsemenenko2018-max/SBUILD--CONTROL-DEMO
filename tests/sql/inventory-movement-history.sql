-- Disposable warehouse database, after ordinary column grants (not owner price RPC).
begin;
grant usage on schema auth to authenticated;
alter table public.sbuild_inventory_movements enable row level security;
create policy fixture_movement_history_two_projects on public.sbuild_inventory_movements for select to authenticated using (
 (select auth.uid())='00000000-0000-4000-8000-000000009961'
 and project_id in ('00000000-0000-4000-8000-000000009962','00000000-0000-4000-8000-000000009963')
);
insert into public.sbuild_inventory_movements(id,project_id,material_name,unit,quantity,kind,purchase_price,customer_price,created_at)
values
 ('00000000-0000-4000-8000-000000009964','00000000-0000-4000-8000-000000009962','First','kg',1,'receipt',99,111,'2026-01-09 22:00Z'),
 ('00000000-0000-4000-8000-000000009965','00000000-0000-4000-8000-000000009962','Second','kg',1,'receipt',77,121,'2026-01-09 22:00Z'),
 ('00000000-0000-4000-8000-000000009966','00000000-0000-4000-8000-000000009962','Next day','kg',1,'receipt',77,121,'2026-01-10 22:00Z'),
 ('00000000-0000-4000-8000-000000009967','00000000-0000-4000-8000-000000009963','Other project','kg',1,'receipt',51,85,'2026-01-10 21:59Z'),
 ('00000000-0000-4000-8000-000000009968','00000000-0000-4000-8000-000000009969','Unassigned','kg',1,'receipt',51,85,'2026-01-10 21:59Z');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009961',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000009962';
 first_row record;
 second_row record;
begin
 select * into strict first_row from public.sbuild_inventory_movement_history(project,'2026-01-10','2026-01-10',1);
 assert first_row.material_name='Second';
 assert not (to_jsonb(first_row) ?| array['purchase_price','customer_price','profit']);
 select * into strict second_row from public.sbuild_inventory_movement_history(
   project,'2026-01-10','2026-01-10',1,first_row.created_at,first_row.id);
 assert second_row.material_name='First';
 assert not exists(select 1 from public.sbuild_inventory_movement_history(
   project,'2026-01-10','2026-01-10',1,second_row.created_at,second_row.id));
 assert (select material_name from public.sbuild_inventory_movement_history(
   '00000000-0000-4000-8000-000000009963','2026-01-10','2026-01-10'))='Other project';
 assert not exists(select 1 from public.sbuild_inventory_movement_history(
   '00000000-0000-4000-8000-000000009969','2026-01-10','2026-01-10'));
 begin
   perform public.sbuild_inventory_movement_history(project,'2026-01-10','2026-01-10',101);
   raise exception 'Oversized page accepted';
 exception when invalid_parameter_value then null; end;
end $$;
rollback;
