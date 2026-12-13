-- Run after the service visit migration with the same disposable baseline fixture.
begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000008751','Service foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000008751'),
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000000912');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000903';
  other_project constant uuid := '00000000-0000-4000-8000-000000000902';
  worker constant uuid := '00000000-0000-4000-8000-000000000912';
  visit constant uuid := '00000000-0000-4000-8000-000000008752';
  cancelled_visit constant uuid := '00000000-0000-4000-8000-000000008753';
  rate_one constant uuid := '00000000-0000-4000-8000-000000008754';
  rate_two constant uuid := '00000000-0000-4000-8000-000000008755';
  foreign_rate constant uuid := '00000000-0000-4000-8000-000000008756';
  quote_one constant uuid := '00000000-0000-4000-8000-000000008757';
  quote_two constant uuid := '00000000-0000-4000-8000-000000008758';
  cancelled_quote constant uuid := '00000000-0000-4000-8000-000000008759';
begin
  perform public.sbuild_enable_service_project(project);
  perform public.sbuild_enable_service_project(other_project);
  perform public.sbuild_schedule_service_visit(visit,project,worker,'Inspect connection','2027-01-10');
  perform public.sbuild_schedule_service_visit(cancelled_visit,project,worker,'Replace connector','2027-01-11');
  begin
    perform public.sbuild_record_service_rate_version(rate_one,project,'GBP',27536,45107);
    raise exception 'A currency outside the supported set was accepted';
  exception when invalid_parameter_value then null; end;
  assert public.sbuild_record_service_rate_version(rate_one,project,'UAH',27536,45107) = rate_one;
  assert public.sbuild_record_service_rate_version(rate_one,project,'UAH',27536,45107) = rate_one;
  begin
    perform public.sbuild_record_service_rate_version(rate_one,project,'UAH',27537,45107);
    raise exception 'A retry changed an existing tariff version';
  exception when unique_violation then null; end;
  perform public.sbuild_record_service_rate_version(foreign_rate,other_project,'UAH',27700,43400);
  begin
    perform public.sbuild_quote_service_visit(quote_one,visit,foreign_rate);
    raise exception 'A foreign project rate version was accepted';
  exception when check_violation then null; end;
  assert public.sbuild_quote_service_visit(quote_one,visit,rate_one) = quote_one;
  assert exists (
    select 1 from public.sbuild_service_visit_quotes
    where id = quote_one and currency = 'UAH' and worker_minor = 27536 and client_minor = 45107
      and not worker_overridden and not client_overridden
  );
  perform public.sbuild_record_service_rate_version(rate_two,project,'PLN',41592,61519);
  begin
    perform public.sbuild_quote_service_visit(quote_two,visit,rate_two,0);
    raise exception 'Override lacked a reason';
  exception when invalid_parameter_value then null; end;
  assert public.sbuild_quote_service_visit(quote_two,visit,rate_two,0,61522,'Confirmed independent rates') = quote_two;
  assert exists (
    select 1 from public.sbuild_service_visit_quotes
    where id = quote_two and currency = 'PLN' and worker_minor = 0 and client_minor = 61522
      and worker_overridden and client_overridden
  );
  begin
    perform public.sbuild_accept_service_visit_quote(visit,quote_one);
    raise exception 'An outdated quote was accepted';
  exception when check_violation then null; end;
  assert public.sbuild_accept_service_visit_quote(visit,quote_two) = quote_two;
  assert public.sbuild_accept_service_visit_quote(visit,quote_two) = quote_two;
  begin
    perform public.sbuild_quote_service_visit(gen_random_uuid(),visit,rate_two,100,null,'Replace accepted amount');
    raise exception 'An accepted quote was replaced';
  exception when check_violation then null; end;
  begin
    update public.sbuild_service_visit_quotes set worker_minor = 20000 where id = quote_two;
    raise exception 'Direct write mutated an accepted quote';
  exception when insufficient_privilege then null; end;
  perform public.sbuild_quote_service_visit(cancelled_quote,cancelled_visit,rate_one);
  perform public.sbuild_close_service_visit(cancelled_visit,'cancelled');
  begin
    perform public.sbuild_accept_service_visit_quote(cancelled_visit,cancelled_quote);
    raise exception 'A cancelled visit was financially accepted';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_quote_service_visit(gen_random_uuid(),cancelled_visit,rate_two);
    raise exception 'A cancelled visit received a replacement quote';
  exception when check_violation then null; end;
  assert public.sbuild_quote_service_visit(cancelled_quote,cancelled_visit,rate_one) = cancelled_quote;
  assert (select count(*) from public.sbuild_service_visit_quote_acceptances) = 1;
  assert exists (
    select 1 from public.sbuild_service_visit_quotes
    where id = quote_one and worker_minor = 27536 and client_minor = 45107
  );
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008751',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_service_rate_versions);
  assert not exists (select 1 from public.sbuild_service_visit_quotes);
  assert not exists (select 1 from public.sbuild_service_visit_quote_acceptances);
  begin
    perform public.sbuild_quote_service_visit(gen_random_uuid(),'00000000-0000-4000-8000-000000008752',
      '00000000-0000-4000-8000-000000008754');
    raise exception 'Foreman saw or changed full rates';
  exception when insufficient_privilege then null; end;
end $$;

rollback;
