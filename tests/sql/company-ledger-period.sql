-- Disposable client snapshot fixture and project_finance_ledger.sql.
begin;
grant select on public.sbuild_projects to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare
 a constant uuid := '00000000-0000-4000-8000-000000000901';
 b constant uuid := '00000000-0000-4000-8000-000000000902';
 rev constant uuid := '00000000-0000-4000-8000-000000009990';
 result record;
begin
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),a,'customer_charge',12345,'2026-01-01','Charge',null);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),b,'customer_charge',12345,'2026-01-31','Charge',null);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),a,'customer_payment',111,'2026-01-31','Payment',null);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),a,'customer_advance',222,'2026-01-15','Advance',null);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),a,'customer_refund',333,'2026-01-16','Refund',null);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),a,'transport_expense',444,'2026-01-17','Transport',null);
 perform public.sbuild_record_project_finance_entry(rev,a,'customer_charge',555,'2026-01-18','Reversed charge',null);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),a,'reversal',null,'2026-02-01','Reversal',rev);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),b,'customer_payment',666,'2026-02-01','Outside month',null);
 assert (select count(*) from public.sbuild_owner_company_ledger_period('2026-01-01','2026-01-31'))=2;
 select * into strict result from public.sbuild_owner_company_ledger_period('2026-01-01','2026-01-31') where project_id=a;
 assert (result.currency,result.charged_cents,result.paid_cents,result.advance_cents,result.refunded_cents,result.transport_cents,
   result.entry_count)=('UAH','12345','111','222','333','444',5::bigint);
 select * into strict result from public.sbuild_owner_company_ledger_period('2026-01-01','2026-01-31') where project_id=b;
 assert result.charged_cents='12345' and result.paid_cents='0' and result.entry_count=1;
 begin
   perform public.sbuild_owner_company_ledger_period('2026-02-01','2026-01-01');
   raise exception 'Invalid range accepted';
 exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
 begin
   perform public.sbuild_owner_company_ledger_period('2026-01-01','2026-01-31');
   raise exception 'Worker read ledger';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
