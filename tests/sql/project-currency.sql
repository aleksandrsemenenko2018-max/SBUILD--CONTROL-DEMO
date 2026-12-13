-- Run in the disposable service visit suite after service rates and project finance ledger.
begin;
insert into public.sbuild_project_members(project_id, user_id) values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000901';
  other_project constant uuid := '00000000-0000-4000-8000-000000000902';
  first_change constant uuid := '00000000-0000-4000-8000-000000008921';
  last_change constant uuid := '00000000-0000-4000-8000-000000008922';
  rate constant uuid := '00000000-0000-4000-8000-000000008923';
  visit constant uuid := '00000000-0000-4000-8000-000000008924';
  quote constant uuid := '00000000-0000-4000-8000-000000008925';
begin
  assert exists (select 1 from public.sbuild_project_currency(project) where currency = 'UAH' and revision = 0);
  assert exists (select 1 from public.sbuild_project_currency(other_project) where currency = 'UAH' and revision = 0);

  perform public.sbuild_enable_service_project(project);
  perform public.sbuild_record_service_rate_version(rate,project,'UAH',27531,46121);
  perform public.sbuild_schedule_service_visit(visit,project,'00000000-0000-4000-8000-000000000912',
    'A visit with historical UAH','2027-01-10');
  perform public.sbuild_quote_service_visit(quote,visit,rate);
  perform public.sbuild_accept_service_visit_quote(visit,quote);
  perform public.sbuild_record_project_finance_entry('00000000-0000-4000-8000-000000008926',
    project,'customer_charge',99999,'2025-12-31','Existing ledger record',null);

  assert public.sbuild_set_project_currency(first_change,project,'USD',0) = 1;
  assert public.sbuild_set_project_currency(last_change,project,'PLN',1) = 2;
  assert public.sbuild_set_project_currency(first_change,project,'USD',0) = 1;
  assert exists (select 1 from public.sbuild_project_currency(project) where currency = 'PLN' and revision = 2);
  assert exists (select 1 from public.sbuild_project_currency(other_project) where currency = 'UAH' and revision = 0);
  assert (select count(*) from public.sbuild_project_currency_versions) = 2;
  assert exists (select 1 from public.sbuild_project_currency_versions where project_id = project
    and currency = 'USD' and revision = 1 and changed_by = auth.uid());

  begin
    perform public.sbuild_set_project_currency(gen_random_uuid(),project,'EUR',1);
    raise exception 'A stale revision overwrote the current preference';
  exception when serialization_failure then null; end;
  begin
    perform public.sbuild_set_project_currency(first_change,other_project,'USD',0);
    raise exception 'An operation ID was reused on another project';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_set_project_currency(gen_random_uuid(),project,'JPY',2);
    raise exception 'An unsupported service currency was accepted';
  exception when invalid_parameter_value then null; end;

  assert exists (select 1 from public.sbuild_service_rate_versions where id = rate
    and currency = 'UAH' and worker_minor = 27531 and client_minor = 46121);
  assert exists (select 1 from public.sbuild_service_visit_quotes where id = quote
    and currency = 'UAH' and worker_minor = 27531 and client_minor = 46121);
  assert (select amount_cents from public.sbuild_project_finance_ledger) = 99999;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000901';
begin
  assert exists (select 1 from public.sbuild_project_currency(project) where currency = 'PLN' and revision = 2);
  assert not exists (select 1 from public.sbuild_project_currency_versions);
  begin
    perform public.sbuild_set_project_currency(gen_random_uuid(),project,'EUR',2);
    raise exception 'A worker changed a project currency';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_project_currency('00000000-0000-4000-8000-000000000902');
    raise exception 'A worker read another project currency';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
delete from public.sbuild_project_members
where project_id = '00000000-0000-4000-8000-000000000901'
  and user_id = '00000000-0000-4000-8000-000000000912';
set local role authenticated;
do $$ begin
  begin
    perform public.sbuild_project_currency('00000000-0000-4000-8000-000000000901');
    raise exception 'Revoked project membership kept preference access';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
