begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select public.sbuild_record_inventory_once(gen_random_uuid(), '00000000-0000-4000-8000-000000000010',
  'receipt', 'Synthetic load mortar ' || :'level', 'kg', :'stock'::numeric);
commit;
