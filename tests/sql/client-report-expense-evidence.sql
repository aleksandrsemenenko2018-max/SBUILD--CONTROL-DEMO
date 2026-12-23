\set ON_ERROR_STOP on
begin;
-- The shared attachment fixture intentionally omits these canonical expense fields.
-- Add their synthetic projections only inside this test transaction.
alter table public.sbuild_expenses add column if not exists description text,
  add column if not exists amount numeric;
create function public.qa_expense_id(n int) returns uuid language sql immutable
as $$ select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
insert into public.sbuild_projects(id,name,status)
values (qa_expense_id(31001),'Fixture A','active'),(qa_expense_id(31002),'Fixture B','active');
insert into public.sbuild_profiles(user_id,full_name,role,active)
values (qa_expense_id(31003),'Owner','owner',true),(qa_expense_id(31004),'Worker','worker',true);
insert into public.sbuild_zones(id,project_id,name) values (qa_expense_id(31005),qa_expense_id(31001),'Room A');
insert into sbuild_private.client_operation_cutovers(project_id,start_day,enabled_by)
values (qa_expense_id(31001),'2025-06-02',qa_expense_id(31003));
insert into sbuild_private.client_operations(id,project_id,zone_id,label,quantity,unit,subtotal,closed_by)
select qa_expense_id(n),qa_expense_id(31001),qa_expense_id(31005),'Operation',1,'ea',100,qa_expense_id(31003)
from (values(31007),(31008)) r(n);
insert into sbuild_private.client_operation_publications(operation_id,period_start,period_end,published_by)
values (qa_expense_id(31007),'2025-06-09','2025-06-15',qa_expense_id(31003));
insert into public.sbuild_client_report_charges(id,project_id,charge_date,kind,description,amount_cents,approved_by)
select qa_expense_id(n),qa_expense_id(31001),'2025-06-09','other','Issued charge',15000,qa_expense_id(31003)
from generate_series(31021,31024) g(n);
insert into sbuild_private.client_operation_charges(charge_id,operation_id,charge_date,kind,description,subtotal)
select qa_expense_id(n),qa_expense_id(31007),'2025-06-09','other','Issued charge',15000
from generate_series(31021,31023) g(n);
insert into public.sbuild_expenses(id,project_id,incurred_on,receipt_path,description,amount)
values
 (qa_expense_id(31031),qa_expense_id(31001),'2025-06-09',qa_expense_id(31001)::text||'/proof.png','Receipt source',120.25),
 (qa_expense_id(31032),qa_expense_id(31001),'2025-06-09',null,'No-receipt source',45),
 (qa_expense_id(31033),qa_expense_id(31002),'2025-06-09',null,'Other project',99),
 (qa_expense_id(31034),qa_expense_id(31001),'2025-06-09',null,'Second no-receipt source',59);
insert into sbuild_private.client_operation_receipts(receipt_id,operation_id,receipt_date,source_path,reviewed_png)
values (qa_expense_id(31031),qa_expense_id(31007),'2025-06-09',qa_expense_id(31001)::text||'/proof.png',decode(repeat('ab',57),'hex'));

set local role authenticated;
select set_config('request.jwt.claim.sub',qa_expense_id(31003)::text,true);
select set_config('qa.expense_report',public.sbuild_issue_client_report_identity(
 qa_expense_id(31001),'2025-06-09','2025-06-15',qa_expense_id(31050),null,true)::text,true);
reset role;
insert into sbuild_private.client_operation_publications(operation_id,period_start,period_end,published_by)
values (qa_expense_id(31008),'2025-06-09','2025-06-15',qa_expense_id(31003));
insert into sbuild_private.client_operation_charges(charge_id,operation_id,charge_date,kind,description,subtotal)
values (qa_expense_id(31024),qa_expense_id(31008),'2025-06-09','other','Later charge',15000);

set local role authenticated;
do $$
declare
 p uuid:=qa_expense_id(31001); r uuid:=current_setting('qa.expense_report')::uuid;
 args jsonb; rev1 text; rev2 text; rev3 text;
begin
 args:=public.sbuild_client_report_expense_evidence_context(p,r);
 assert args->>'status'='available' and jsonb_array_length(args->'charges')=3;
 assert jsonb_array_length(args->'expenses')=3;
 select e->>'sourceVersion' into rev1 from jsonb_array_elements(args->'expenses') e where (e->>'expenseId')::uuid=qa_expense_id(31031);
 select e->>'sourceVersion' into rev2 from jsonb_array_elements(args->'expenses') e where (e->>'expenseId')::uuid=qa_expense_id(31032);
 select e->>'sourceVersion' into rev3 from jsonb_array_elements(args->'expenses') e where (e->>'expenseId')::uuid=qa_expense_id(31034);
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31021),qa_expense_id(31031),rev1,'UAH',null,qa_expense_id(31051),false);
  raise exception 'Implicit approval';
 exception when check_violation then null; end;
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31024),qa_expense_id(31031),rev1,'UAH',null,qa_expense_id(31051),true);
  raise exception 'Accepted a charge published after issuance';
 exception when check_violation then null; end;
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31021),qa_expense_id(31033),rev1,'UAH',null,qa_expense_id(31051),true);
  raise exception 'Accepted a foreign expense';
 exception when check_violation then null; end;
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31021),qa_expense_id(31031),'stale','UAH',null,qa_expense_id(31051),true);
  raise exception 'Accepted stale source version';
 exception when check_violation then null; end;
 assert public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31021),qa_expense_id(31031),rev1,'EUR',null,qa_expense_id(31051),true)=qa_expense_id(31051);
 assert public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31021),qa_expense_id(31031),rev1,'EUR',null,qa_expense_id(31051),true)=qa_expense_id(31051);
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31021),qa_expense_id(31031),rev1,'USD',null,qa_expense_id(31051),true);
  raise exception 'Currency changed on replay';
 exception when unique_violation then null; end;
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31022),qa_expense_id(31031),rev1,'EUR',null,qa_expense_id(31052),true);
  raise exception 'Same receipt linked to two charges';
 exception when unique_violation then null; end;
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31021),qa_expense_id(31034),rev3,'UAH','No slip',qa_expense_id(31052),true);
  raise exception 'Same charge linked to two expenses';
 exception when unique_violation then null; end;
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31022),qa_expense_id(31032),rev2,'UAH',null,qa_expense_id(31052),true);
  raise exception 'Missing receipt reason accepted';
 exception when check_violation then null; end;
 assert public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31022),qa_expense_id(31032),rev2,'UAH','No slip',qa_expense_id(31052),true)=qa_expense_id(31052);
 args:=public.sbuild_client_report_expense_evidence_context(p,r);
 assert args#>>'{approved,0,actualCents}'='12025' and args#>>'{approved,0,chargeCents}'='15000';
 assert jsonb_array_length(args->'approved')=2 and jsonb_array_length(args->'charges')=1;
end $$;
reset role;
update public.sbuild_client_report_charges set revoked_at=now(),revoked_by=qa_expense_id(31003) where id=qa_expense_id(31021);
set local role authenticated;
do $$
declare p uuid:=qa_expense_id(31001); r uuid:=current_setting('qa.expense_report')::uuid;
begin
 assert public.sbuild_client_report_expense_evidence_context(p,r)#>>'{approved,0,status}'='unavailable';
 begin
  perform public.sbuild_confirm_client_report_expense_evidence(p,r,qa_expense_id(31021),qa_expense_id(31031),'unused','EUR',null,qa_expense_id(31051),true);
  raise exception 'Replay ignored charge revocation';
 exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub',qa_expense_id(31004)::text,true);
do $$ begin
 perform public.sbuild_client_report_expense_evidence_context(qa_expense_id(31001),current_setting('qa.expense_report')::uuid);
 raise exception 'Worker read private evidence';
exception when insufficient_privilege then null;
end $$;
rollback;
