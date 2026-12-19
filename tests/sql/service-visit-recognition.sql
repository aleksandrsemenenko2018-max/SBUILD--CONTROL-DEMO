-- Apply after service_visit_rates.sql and the actual staged project_finance_ledger.sql.
begin;

-- Sentinel with the weekly payout contract. Preparation is independent of installing payroll.
create table public.sbuild_weekly_payouts (
  id uuid primary key,
  project_id uuid not null,
  worker_id uuid not null,
  week_start date not null,
  amount numeric not null,
  status text not null
);
insert into public.sbuild_weekly_payouts values (
  '00000000-0000-4000-8000-000000008800','00000000-0000-4000-8000-000000000903',
  '00000000-0000-4000-8000-000000000912','2025-12-29',10.75,'paid'
);
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000008801','Project foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000008801'),
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000000912');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000903';
  worker constant uuid := '00000000-0000-4000-8000-000000000912';
  completed constant uuid := '00000000-0000-4000-8000-000000008802';
  no_quote constant uuid := '00000000-0000-4000-8000-000000008803';
  cancelled constant uuid := '00000000-0000-4000-8000-000000008804';
  rate constant uuid := '00000000-0000-4000-8000-000000008805';
  quote constant uuid := '00000000-0000-4000-8000-000000008806';
  cancelled_quote constant uuid := '00000000-0000-4000-8000-000000008807';
  first_prepared timestamptz;
  denied_visit uuid;
begin
  perform public.sbuild_record_project_finance_entry('00000000-0000-4000-8000-000000008808',
    project,'customer_charge',12345,'2025-12-31','Independent legacy charge',null);
  perform public.sbuild_enable_service_project(project);
  perform public.sbuild_schedule_service_visit(completed,project,worker,'Visit ready','2027-01-10');
  perform public.sbuild_schedule_service_visit(no_quote,project,worker,'No agreed quote','2027-01-10');
  perform public.sbuild_schedule_service_visit(cancelled,project,worker,'Cancelled visit','2027-01-10');
  perform public.sbuild_record_service_rate_version(rate,project,'PLN',0,45107);
  perform public.sbuild_quote_service_visit(quote,completed,rate);
  perform public.sbuild_quote_service_visit(cancelled_quote,cancelled,rate);
  perform public.sbuild_accept_service_visit_quote(completed,quote);
  perform public.sbuild_accept_service_visit_quote(cancelled,cancelled_quote);
  perform public.sbuild_close_service_visit(no_quote,'completed');
  perform public.sbuild_close_service_visit(cancelled,'cancelled');
  foreach denied_visit in array array[completed,no_quote,cancelled] loop
    begin
      perform public.sbuild_prepare_service_visit_recognition(denied_visit);
      raise exception 'A scheduled, cancelled or unquoted visit was prepared';
    exception when check_violation then null; end;
  end loop;
  assert not exists (select 1 from public.sbuild_service_visit_recognition);

  perform public.sbuild_close_service_visit(completed,'completed');
  assert public.sbuild_prepare_service_visit_recognition(completed) = completed;
  select source.prepared_at into strict first_prepared from public.sbuild_service_visit_recognition source
    where source.visit_id = completed and source.quote_id = quote
      and source.currency = 'PLN' and source.worker_minor = 0 and source.client_minor = 45107;
  assert public.sbuild_prepare_service_visit_recognition(completed) = completed;
  assert (select count(*) from public.sbuild_service_visit_recognition) = 1;
  assert (select prepared_at from public.sbuild_service_visit_recognition where visit_id = completed) = first_prepared;
  perform public.sbuild_record_service_rate_version(gen_random_uuid(),project,'PLN',28000,50000);
  assert exists (select 1 from public.sbuild_service_visit_recognition where visit_id = completed
    and currency = 'PLN' and worker_minor = 0 and client_minor = 45107);

  begin
    update public.sbuild_service_visit_quotes set client_minor = 1 where id = quote;
    raise exception 'Preparation allowed accepted quote mutation';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.sbuild_service_visit_recognition_preparations where visit_id = completed;
    raise exception 'Preparation could be removed directly';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008801',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_service_visit_recognition);
  assert not exists (select 1 from public.sbuild_service_worker_recognition('00000000-0000-4000-8000-000000000903'));
  begin
    perform public.sbuild_prepare_service_visit_recognition('00000000-0000-4000-8000-000000008802');
    raise exception 'A foreman could prepare financial amounts';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
declare
  own_result record;
begin
  assert not exists (select 1 from public.sbuild_service_visit_recognition);
  select * into strict own_result
  from public.sbuild_service_worker_recognition('00000000-0000-4000-8000-000000000903');
  assert own_result.visit_id = '00000000-0000-4000-8000-000000008802'
    and own_result.currency = 'PLN' and own_result.worker_minor = 0;
  assert not (to_jsonb(own_result) ? 'client_minor');
end $$;

reset role;
do $$ begin
  assert (select count(*) from public.sbuild_project_finance_ledger) = 1;
  assert (select amount_cents from public.sbuild_project_finance_ledger) = 12345;
  assert (select count(*) from public.sbuild_weekly_payouts) = 1;
  assert (select amount from public.sbuild_weekly_payouts) = 10.75;
end $$;
rollback;
