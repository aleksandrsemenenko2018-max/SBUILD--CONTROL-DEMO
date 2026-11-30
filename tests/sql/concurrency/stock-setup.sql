begin;
do $$ begin
  if current_database() <> 'sbuild_warehouse_test'
    or to_regclass('public.sbuild_material_requests') is null
    or exists (select 1 from public.sbuild_inventory_movements where material_name = 'Synthetic concurrency mortar') then
    raise exception 'Use the fresh disposable warehouse fixture';
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select public.sbuild_record_inventory_once('00000000-0000-4000-8000-000000006001',
  '00000000-0000-4000-8000-000000000010', 'receipt', 'Synthetic concurrency mortar', 'kg', 10);
commit;
