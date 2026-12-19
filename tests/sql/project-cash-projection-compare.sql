begin;
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000009830'),('00000000-0000-4000-8000-000000009839');
insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000009831','Owner A','owner',true),
 ('00000000-0000-4000-8000-000000009832','Owner B','owner',true),
 ('00000000-0000-4000-8000-000000009833','Worker A','worker',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009831',true);
do $verify$
declare p constant uuid := '00000000-0000-4000-8000-000000009830';
 payment constant uuid := '00000000-0000-4000-8000-000000009835';
 day constant date := '2026-12-20';
 lines constant jsonb := '[{"direction":"outflow","date":"2026-12-20","amountCents":12345},
                           {"direction":"inflow","date":"2026-12-20","amountCents":56789}]';
begin
 perform public.sbuild_save_cash_projection_draft(p,0,0,lines);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),p,'customer_charge',12345,day,'Unpaid invoice',null);
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),'00000000-0000-4000-8000-000000009839',
  'transport_expense',12345,day,'Other site',null);
 perform public.sbuild_record_project_finance_entry(payment,p,'customer_payment',56789,day,'Actual receipt',null);
 assert (select array_agg(status order by line_number) from public.sbuild_compare_cash_projection_to_actual(p,1))=
  array['unmatched','single'];
 assert (select ledger_id from public.sbuild_compare_cash_projection_to_actual(p,1) where line_number=2)=payment;
 perform public.sbuild_save_cash_projection_draft(p,1,0,lines||jsonb_build_array(lines->1));
 assert (select count(*) from public.sbuild_compare_cash_projection_to_actual(p,2) where status='ambiguous' and ledger_id is null)=2;
 perform public.sbuild_record_project_finance_entry(gen_random_uuid(),p,'reversal',null,day,'Reversed',payment);
 assert (select count(*) from public.sbuild_compare_cash_projection_to_actual(p,2) where status='unmatched')=3;
 begin
   perform public.sbuild_compare_cash_projection_to_actual(p,1);
   raise exception 'Stale revision was compared';
 exception when serialization_failure then null; end;
end $verify$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009832',true);
do $verify$ begin
 begin
   perform public.sbuild_compare_cash_projection_to_actual('00000000-0000-4000-8000-000000009830',2);
   raise exception 'Another owner saw a private forecast';
 exception when serialization_failure then null; end;
end $verify$;
rollback;
