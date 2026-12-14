begin;
insert into public.sbuild_projects (id,name,status) values
 ('00000000-0000-4000-8000-000000009891','Report Project','active'),
 ('00000000-0000-4000-8000-000000009892','Other Project','active');
insert into public.sbuild_profiles (user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000009893','Owner','owner',true),
 ('00000000-0000-4000-8000-000000009894','Worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009891','00000000-0000-4000-8000-000000009894');
insert into sbuild_private.client_operation_period_headings values
 ('00000000-0000-4000-8000-000000009891','2025-06-09','2025-06-15','Report Project'),
 ('00000000-0000-4000-8000-000000009891','2025-06-16','2025-06-22','Report Project');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009893',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009891';
  other_pid constant uuid := '00000000-0000-4000-8000-000000009892';
  payment constant uuid := '00000000-0000-4000-8000-000000009895';
  advance constant uuid := '00000000-0000-4000-8000-000000009896';
  foreign_payment constant uuid := '00000000-0000-4000-8000-000000009897';
  reversal constant uuid := '00000000-0000-4000-8000-000000009898';
  candidate uuid;
begin
  perform public.sbuild_record_project_finance_entry(payment,pid,'customer_payment',4237,'2025-06-24','Receipt',null);
  perform public.sbuild_record_project_finance_entry(advance,pid,'customer_advance',887,'2025-06-24','Advance',null);
  perform public.sbuild_record_project_finance_entry(foreign_payment,other_pid,'customer_payment',984,'2025-06-24','Other',null);
  foreach candidate in array array[advance,foreign_payment] loop
    begin
      perform public.sbuild_confirm_client_report_payment(pid,'2025-06-09','2025-06-15',candidate,true);
      raise exception 'Accepted a foreign or nonpayment entry';
    exception when check_violation then null; end;
  end loop;
  begin
    perform public.sbuild_confirm_client_report_payment(pid,'2025-06-09','2025-06-15',payment,false);
    raise exception 'Linked a payment without confirmation';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_confirm_client_report_payment(pid,'2025-06-09','2025-06-14',payment,true);
    raise exception 'Linked payment to a nonissued interval';
  exception when check_violation then null; end;
  assert public.sbuild_confirm_client_report_payment(pid,'2025-06-09','2025-06-15',payment,true) = payment;
  assert public.sbuild_confirm_client_report_payment(pid,'2025-06-09','2025-06-15',payment,true) = payment;
  begin
    perform public.sbuild_confirm_client_report_payment(pid,'2025-06-16','2025-06-22',payment,true);
    raise exception 'Attributed a payment to two reports';
  exception when unique_violation then null; end;
  assert (select count(*) from public.sbuild_client_report_payments(pid,'2025-06-09','2025-06-15')) = 1;
  assert (select amount_cents from public.sbuild_client_report_payments(pid,'2025-06-09','2025-06-15')) = '4237';
  perform public.sbuild_record_project_finance_entry(reversal,pid,'reversal',null,'2025-06-25','Voided receipt',payment);
  assert not exists (select 1 from public.sbuild_client_report_payments(pid,'2025-06-09','2025-06-15'));
  begin
    perform public.sbuild_confirm_client_report_payment(pid,'2025-06-09','2025-06-15',payment,true);
    raise exception 'Accepted a reversed payment';
  exception when check_violation then null; end;
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009894',true);
do $$
begin
  perform public.sbuild_client_report_payments('00000000-0000-4000-8000-000000009891','2025-06-09','2025-06-15');
  raise exception 'Worker received customer payment data';
exception when insufficient_privilege then null;
end
$$;
rollback;
