-- Run with work-assignments and client-report-snapshot fixtures and the staged finance ledger.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000901';
  other_project constant uuid := '00000000-0000-4000-8000-000000000902';
  forecast uuid := gen_random_uuid();
  competitor uuid := gen_random_uuid();
  first_actual uuid := gen_random_uuid();
  second_actual uuid := gen_random_uuid();
  foreign_actual uuid := gen_random_uuid();
  customer_charge uuid := gen_random_uuid();
begin
  assert public.sbuild_confirm_transport_forecast(forecast,project,'2027-01-10',15000,'Delivery') = forecast;
  assert public.sbuild_confirm_transport_forecast(forecast,project,'2027-01-10',15000,'Delivery') = forecast;
  assert not exists (select 1 from public.sbuild_project_finance_ledger);
  perform public.sbuild_confirm_transport_forecast(competitor,project,'2027-01-11',12000,'Second delivery');
  perform public.sbuild_record_project_finance_entry(first_actual,project,'transport_expense',7000,'2027-01-10','First trip',null);
  perform public.sbuild_record_project_finance_entry(second_actual,project,'transport_expense',5000,'2027-01-11','Second trip',null);
  perform public.sbuild_record_project_finance_entry(foreign_actual,other_project,'transport_expense',5300,'2027-01-10','Other trip',null);
  perform public.sbuild_record_project_finance_entry(customer_charge,project,'customer_charge',6500,'2027-01-10','Customer charge',null);
  assert public.sbuild_match_transport_forecast(forecast,first_actual) = first_actual;
  assert public.sbuild_match_transport_forecast(forecast,first_actual) = first_actual;
  assert public.sbuild_match_transport_forecast(forecast,second_actual) = second_actual;
  begin
    perform public.sbuild_match_transport_forecast(competitor,first_actual);
    raise exception 'Actual expense was used twice';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_match_transport_forecast(forecast,foreign_actual);
    raise exception 'Foreign expense was linked';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_match_transport_forecast(forecast,customer_charge);
    raise exception 'A customer charge was matched as spending';
  exception when check_violation then null; end;
  assert exists (select 1 from public.sbuild_project_transport_reconciliation
    where id = forecast and planned_cents = '15000' and actual_cents = '12000' and remaining_cents = '3000');
  perform public.sbuild_record_project_finance_entry(gen_random_uuid(),project,'reversal',null,'2027-01-12','Trip reversed',second_actual);
  assert exists (select 1 from public.sbuild_project_transport_reconciliation
    where id = forecast and actual_cents = '7000' and remaining_cents = '8000');
  assert (select count(*) from public.sbuild_project_finance_ledger) = 5;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_project_transport_reconciliation);
  begin
    perform public.sbuild_confirm_transport_forecast(gen_random_uuid(),
      '00000000-0000-4000-8000-000000000901','2027-01-10',1000,'Forbidden');
    raise exception 'Worker confirmed financial forecast';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
