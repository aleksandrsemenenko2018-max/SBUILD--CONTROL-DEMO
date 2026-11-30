begin;
set local role authenticated;
select pg_sleep(greatest(0, extract(epoch from (:'start_at'::timestamptz - clock_timestamp()))::double precision));

do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000010';
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000006002', true);
  begin
    perform public.sbuild_record_inventory_once(gen_random_uuid(), project, 'issue', 'Synthetic concurrency mortar', 'kg', 2);
    raise exception 'Nonmanager issued project inventory';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
  begin
    perform public.sbuild_record_inventory_once(gen_random_uuid(), project, 'issue', 'Synthetic concurrency mortar', 'kg', 2);
  exception when invalid_parameter_value then
    if sqlerrm <> 'Insufficient stock' then raise; end if;
  end;
end;
$$;
commit;
