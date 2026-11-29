begin;
set local role authenticated;
select pg_sleep(greatest(0, extract(epoch from (:'start_at'::timestamptz - clock_timestamp()))::double precision));

do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000006101';
  worker constant uuid := '00000000-0000-4000-8000-000000006103';
  payment uuid;
begin
  perform set_config('request.jwt.claim.sub',worker::text,true);
  begin
    perform public.sbuild_record_weekly_payout(project,worker,'2025-06-09');
    raise exception 'Worker recorded their own payment';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000006102',true);
  payment := public.sbuild_record_weekly_payout(project,worker,'2025-06-09');
  if payment is null then raise exception 'Payout ID missing'; end if;
  for i in 1..7 loop
    if public.sbuild_record_weekly_payout(project,worker,'2025-06-09') is distinct from payment then
      raise exception 'Concurrent payout retry returned a different ID';
    end if;
  end loop;
  if not exists (select 1 from public.sbuild_weekly_payouts where id = payment and amount = 300 and status = 'paid') then
    raise exception 'Payout was not the server-calculated amount';
  end if;
end;
$$;
commit;
