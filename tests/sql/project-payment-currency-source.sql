begin;
insert into public.sbuild_projects(id) values('00000000-0000-4000-8000-000000040011'),('00000000-0000-4000-8000-000000040012');
insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000040001','Owner','owner',true),
 ('00000000-0000-4000-8000-000000040002','Worker','worker',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000040001',true);
do $verify$ declare
 project constant uuid := '00000000-0000-4000-8000-000000040011';
 entry constant uuid := '00000000-0000-4000-8000-000000040021';
 first_quote constant uuid := '00000000-0000-4000-8000-000000040031';
 second_quote constant uuid := '00000000-0000-4000-8000-000000040032';
 day constant date := '2026-01-01';
begin
 assert public.sbuild_record_project_fx_quote(first_quote,project,'USD',day,0,40.12345678,'Test source')=1;
 assert public.sbuild_record_foreign_customer_payment(entry,project,day,'Cash record','USD',1234,first_quote)=entry;
 assert public.sbuild_record_project_fx_quote(second_quote,project,'USD',day,1,41,'New test revision')=2;
 assert public.sbuild_record_foreign_customer_payment(entry,project,day,'Cash record','USD',1234,first_quote)=entry;
 assert (select paid_cents from public.sbuild_project_finance_balances where project_id=project)='49512';
 assert (select (original_minor,currency,quote_id)=(1234::bigint,'USD'::text,first_quote)
  from public.sbuild_project_payment_currency_sources where ledger_id=entry);
 begin
   perform public.sbuild_record_foreign_customer_payment(entry,project,day,'Cash record','USD',1234,second_quote);
   raise exception 'Retry silently changed the historical quote';
 exception when unique_violation then null; end;
 begin
   perform public.sbuild_record_foreign_customer_payment(gen_random_uuid(),project,day+1,'Wrong day','USD',1234,first_quote);
   raise exception 'Wrong date quote used';
 exception when check_violation then null; end;
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),project,'reversal',null,day,'Corrected record',entry);
 assert not exists(select 1 from public.sbuild_project_finance_balances where project_id=project);
 assert exists(select 1 from public.sbuild_project_payment_currency_sources where ledger_id=entry);
end $verify$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000040002',true);
do $verify$ begin
 assert not exists(select 1 from public.sbuild_project_payment_currency_sources);
 begin
   perform public.sbuild_record_foreign_customer_payment(gen_random_uuid(),'00000000-0000-4000-8000-000000040011',
    '2026-01-01','Denied','USD',100,'00000000-0000-4000-8000-000000040031');
   raise exception 'Worker recorded a customer payment';
 exception when insufficient_privilege then null; end;
end $verify$;
rollback;
