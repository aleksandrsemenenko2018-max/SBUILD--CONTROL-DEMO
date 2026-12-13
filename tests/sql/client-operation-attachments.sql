begin;
insert into public.sbuild_projects (id, name, status) values
 ('00000000-0000-4000-8000-000000008601', 'Attachment publication fixture', 'active'),
 ('00000000-0000-4000-8000-000000008602', 'Foreign project fixture', 'active');
insert into public.sbuild_zones (id, project_id, name) values
 ('00000000-0000-4000-8000-000000008603','00000000-0000-4000-8000-000000008601','Zone A1');
insert into public.sbuild_profiles (user_id, full_name, role, active) values
 ('00000000-0000-4000-8000-000000008604','Project accountant','worker',true);
insert into public.sbuild_project_members (project_id, user_id) values
 ('00000000-0000-4000-8000-000000008601','00000000-0000-4000-8000-000000008604');
insert into sbuild_private.payroll_project_access (project_id, user_id, duty) values
 ('00000000-0000-4000-8000-000000008601','00000000-0000-4000-8000-000000008604','accountant');

insert into public.sbuild_work_reports
  (id, zone_id, project_id, worker_id, status, work_date, description, quantity, unit, worker_rate, client_rate)
values
 ('00000000-0000-4000-8000-000000008611','00000000-0000-4000-8000-000000008603',
  '00000000-0000-4000-8000-000000008601','00000000-0000-4000-8000-000000000912',
  'owner_approved','2025-12-29','First operation',100,'m²',70,125),
 ('00000000-0000-4000-8000-000000008612','00000000-0000-4000-8000-000000008603',
  '00000000-0000-4000-8000-000000008601','00000000-0000-4000-8000-000000000912',
  'owner_approved','2026-01-09','Second operation',100,'m²',90,125);

select set_config('test.attachment.date', timezone('Europe/Kyiv', statement_timestamp())::date::text, true);
insert into public.sbuild_expenses (id, project_id, incurred_on, receipt_path) values
 ('00000000-0000-4000-8000-000000008621','00000000-0000-4000-8000-000000008601',
  current_setting('test.attachment.date')::date,'00000000-0000-4000-8000-000000008601/receipt.png'),
 ('00000000-0000-4000-8000-000000008622','00000000-0000-4000-8000-000000008602',
  current_setting('test.attachment.date')::date,'00000000-0000-4000-8000-000000008602/receipt.png'),
 ('00000000-0000-4000-8000-000000008623','00000000-0000-4000-8000-000000008601',
  current_setting('test.attachment.date')::date,'00000000-0000-4000-8000-000000008601/receipt.png');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
insert into public.sbuild_client_report_charges
  (id, project_id, charge_date, kind, description, amount_cents, unit, quantity, unit_price_cents)
values
 ('00000000-0000-4000-8000-000000008631','00000000-0000-4000-8000-000000008601',
  current_setting('test.attachment.date')::date,'material','Approved material',12050,'кг',2.5,4820),
 ('00000000-0000-4000-8000-000000008632','00000000-0000-4000-8000-000000008602',
  current_setting('test.attachment.date')::date,'material','Foreign material',25000,null,null,null),
 ('00000000-0000-4000-8000-000000008633','00000000-0000-4000-8000-000000008601',
  current_setting('test.attachment.date')::date,'other','Revoked charge',25000,null,null,null);
select public.sbuild_revoke_client_report_charge('00000000-0000-4000-8000-000000008633');

select public.sbuild_enable_client_operations('00000000-0000-4000-8000-000000008601','2025-12-29');
select public.sbuild_close_client_operation('00000000-0000-4000-8000-000000008641',
  '00000000-0000-4000-8000-000000008601','00000000-0000-4000-8000-000000008603',
  'First operation',100,'m²',array['00000000-0000-4000-8000-000000008611']::uuid[]);
select public.sbuild_close_client_operation('00000000-0000-4000-8000-000000008642',
  '00000000-0000-4000-8000-000000008601','00000000-0000-4000-8000-000000008603',
  'Second operation',100,'m²',array['00000000-0000-4000-8000-000000008612']::uuid[]);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008604',true);
select public.sbuild_review_client_operation('00000000-0000-4000-8000-000000008641');
select public.sbuild_review_client_operation('00000000-0000-4000-8000-000000008642');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);

do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000008601';
  first_op constant uuid := '00000000-0000-4000-8000-000000008641';
  second_op constant uuid := '00000000-0000-4000-8000-000000008642';
  approved_charge constant uuid := '00000000-0000-4000-8000-000000008631';
  foreign_charge constant uuid := '00000000-0000-4000-8000-000000008632';
  revoked_charge constant uuid := '00000000-0000-4000-8000-000000008633';
  receipt constant uuid := '00000000-0000-4000-8000-000000008621';
  foreign_receipt constant uuid := '00000000-0000-4000-8000-000000008622';
  same_path_receipt constant uuid := '00000000-0000-4000-8000-000000008623';
  image constant text := 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC';
  today constant date := current_setting('test.attachment.date')::date;
  rejected_charge uuid;
begin
  begin
    insert into public.sbuild_client_report_charges
      (id, project_id, charge_date, kind, description, amount_cents, unit, quantity, unit_price_cents)
    values ('00000000-0000-4000-8000-000000008634',project,today,'material','Wrong total',1,'кг',2.5,4820);
    raise exception 'An incorrect client material subtotal was accepted';
  exception when check_violation then null;
  end;
  assert (select count(*) from public.sbuild_client_operation_receipt_candidates(project, today-3, today)) = 2;
  foreach rejected_charge in array array[foreign_charge, revoked_charge] loop
    begin
      perform public.sbuild_publish_client_operation(first_op, today-6, today, array[rejected_charge], '[]');
      raise exception 'A foreign or revoked charge was published';
    exception when check_violation then null;
    end;
  end loop;
  begin
    perform public.sbuild_publish_client_operation(first_op, today-6, today, array[approved_charge],
      jsonb_build_array(jsonb_build_object('receipt_id', foreign_receipt, 'image_base64', image)));
    raise exception 'A receipt from a foreign source was published';
  exception when check_violation then null;
  end;
  begin
    perform public.sbuild_publish_client_operation(first_op, today-6, today, array[approved_charge],
      jsonb_build_array(jsonb_build_object('receipt_id', receipt, 'image_base64', 'not a PNG')));
    raise exception 'An invalid raster was published';
  exception when invalid_parameter_value then null;
  end;
  assert not exists (select 1 from public.sbuild_client_operation_lines(project, today-6, today));
  perform public.sbuild_record_project_finance_entry('00000000-0000-4000-8000-000000008651',
    project,'customer_charge',10000,today-8,'Earlier customer charge',null);
  perform public.sbuild_record_project_finance_entry('00000000-0000-4000-8000-000000008652',
    project,'customer_payment',4000,today-1,'Earlier payment',null);
  perform public.sbuild_record_project_finance_entry('00000000-0000-4000-8000-000000008653',
    project,'customer_payment',500,today+1,'Payment outside the report',null);
  assert public.sbuild_publish_client_operation(first_op, today-6, today, array[approved_charge],
    jsonb_build_array(jsonb_build_object('receipt_id', receipt, 'image_base64', image)));
  perform public.sbuild_record_project_finance_entry('00000000-0000-4000-8000-000000008654',
    project,'reversal',null,today,'Payment correction recorded after publication',
    '00000000-0000-4000-8000-000000008652');
  assert public.sbuild_client_report_financial_balance(project,today-6,today) =
    '{"charged_cents":"10000","paid_cents":"4000","advance_cents":"0","refunded_cents":"0"}'::jsonb;
  assert not public.sbuild_publish_client_operation(first_op, today-4, today, '{}'::uuid[], '[]');
  assert public.sbuild_client_report_financial_balance(project,today-4,today) is null;
  assert not exists (select 1 from public.sbuild_client_operation_receipt_candidates(project, today-4, today));

  begin
    perform public.sbuild_publish_client_operation(second_op, today-4, today, array[approved_charge], '[]');
    raise exception 'Overlapping publication duplicated an approved charge';
  exception when unique_violation then null;
  end;
  begin
    perform public.sbuild_publish_client_operation(second_op, today-4, today, '{}'::uuid[],
      jsonb_build_array(jsonb_build_object('receipt_id', same_path_receipt, 'image_base64', image)));
    raise exception 'Overlapping publication duplicated a receipt using another source record';
  exception when unique_violation then null;
  end;
  assert not exists (select 1 from public.sbuild_client_operation_lines(project, today-4, today));
  assert exists (select 1 from public.sbuild_client_operation_charges(project, today-6,today)
    where operation_id = first_op and description = 'Approved material' and subtotal = '12050');
  assert exists (select 1 from public.sbuild_client_operation_receipts(project, today-6,today)
    where operation_id = first_op and receipt_date = today and image_base64 = image);
end;
$$;

select public.sbuild_revoke_client_report_charge('00000000-0000-4000-8000-000000008631');
reset role;
delete from public.sbuild_expenses where id = '00000000-0000-4000-8000-000000008621';
set local role authenticated;
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000008601';
  first_op constant uuid := '00000000-0000-4000-8000-000000008641';
  today constant date := current_setting('test.attachment.date')::date;
begin
  assert exists (select 1 from public.sbuild_client_operation_charge_details(project, today-6,today)
    where operation_id = first_op and description = 'Approved material' and subtotal = '12050'
      and unit = 'кг' and quantity = '2.5' and unit_price_cents = '4820');
  assert (select image_base64 from public.sbuild_client_operation_receipts(project, today-6,today))
    = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC';
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008604',true);
  begin
    perform public.sbuild_client_report_financial_balance(project,today-6,today);
    raise exception 'An accountant obtained the customer report balance';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_client_operation_receipts(project,today-6,today);
    raise exception 'An accountant obtained published receipt bytes';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
