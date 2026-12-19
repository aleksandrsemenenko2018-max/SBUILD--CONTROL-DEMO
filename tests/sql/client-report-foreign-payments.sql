begin;
insert into sbuild_private.client_operation_period_headings(project_id,period_start,period_end,project_name) values
 ('00000000-0000-4000-8000-000000000901','2025-12-29','2026-01-04','QA reporting');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare
 p constant uuid:='00000000-0000-4000-8000-000000000901';
 quote constant uuid:='00000000-0000-4000-8000-000000004850';
 e constant uuid:='00000000-0000-4000-8000-000000004851';
 draft constant uuid:='00000000-0000-4000-8000-000000004852';
 day constant date:='2026-01-01';
 start_day constant date:='2025-12-29';
 end_day constant date:='2026-01-04';
 result record;
begin
 perform public.sbuild_record_project_fx_quote(quote,p,'USD',day,0,40.12345678,'QA exchange quote');
 perform public.sbuild_record_foreign_customer_payment(e,p,day,'Synthetic confirmed payment','USD',1234,quote);
 perform public.sbuild_record_foreign_customer_payment(draft,p,day,'Synthetic unassigned payment','USD',1500,quote);
 assert not exists(select 1 from public.sbuild_client_report_foreign_payments(p,start_day,end_day));
 perform public.sbuild_confirm_client_report_payment(p,start_day,end_day,e,true);
 select * into strict result from public.sbuild_client_report_foreign_payments(p,start_day,end_day);
 assert result.currency='USD' and result.original_minor='1234' and result.booked_uah_cents='49512';
 assert not (to_jsonb(result) ?| array['quote_id','ledger_id','note','worker_rate','uAH_per_unit','actor']);
 assert not exists(select 1 from public.sbuild_client_report_foreign_payments(p,start_day,end_day+1));
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),p,'reversal',null,day,'QA reversal',e);
 assert not exists(select 1 from public.sbuild_client_report_foreign_payments(p,start_day,end_day));
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
 begin
  perform public.sbuild_client_report_foreign_payments('00000000-0000-4000-8000-000000000901','2025-12-29','2026-01-04');
  raise exception 'The worker read customer payment metadata';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
