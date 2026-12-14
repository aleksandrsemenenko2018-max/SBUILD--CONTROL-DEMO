begin;
select set_config('test.chain.project','00000000-0000-4000-8000-000000009401',true);
select set_config('test.chain.zone','00000000-0000-4000-8000-000000009402',true);
select set_config('test.chain.report','00000000-0000-4000-8000-000000009403',true);
select set_config('test.chain.owner','00000000-0000-4000-8000-000000009410',true);
select set_config('test.chain.worker','00000000-0000-4000-8000-000000009411',true);
select set_config('test.chain.first','00000000-0000-4000-8000-000000009412',true);
select set_config('test.chain.delegate','00000000-0000-4000-8000-000000009413',true);
select set_config('test.chain.accountant','00000000-0000-4000-8000-000000009414',true);
select set_config('test.chain.delegation','00000000-0000-4000-8000-000000009415',true);
select set_config('test.chain.correction','00000000-0000-4000-8000-000000009416',true);
select set_config('test.chain.request','00000000-0000-4000-8000-000000009421',true);
select set_config('test.chain.checklist','00000000-0000-4000-8000-000000009422',true);
select set_config('test.chain.photo',current_setting('test.chain.project') || '/' ||
  current_setting('test.chain.report') || '/00000000-0000-4000-8000-000000009417.jpg',true);

insert into public.sbuild_projects (id,name) values (current_setting('test.chain.project')::uuid,'Synthetic commissioning');
insert into public.sbuild_zones (id,project_id,name)
values (current_setting('test.chain.zone')::uuid,current_setting('test.chain.project')::uuid,'Plant room');
insert into public.sbuild_profiles values
 (current_setting('test.chain.owner')::uuid,'Director','owner',true),
 (current_setting('test.chain.worker')::uuid,'Installer','worker',true),
 (current_setting('test.chain.first')::uuid,'First reviewer','foreman',true),
 (current_setting('test.chain.delegate')::uuid,'Delegate','foreman',true),
 (current_setting('test.chain.accountant')::uuid,'Accountant','accountant',true);
insert into public.sbuild_project_members
select current_setting('test.chain.project')::uuid, current_setting(actor)::uuid
from unnest(array['test.chain.worker','test.chain.first','test.chain.delegate','test.chain.accountant']) actor;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
-- Assignment INSERT grants do not accept caller-selected IDs.
insert into public.sbuild_work_assignments (project_id,zone_id,assigned_to,title,instruction_text)
values (current_setting('test.chain.project')::uuid,current_setting('test.chain.zone')::uuid,
 current_setting('test.chain.worker')::uuid,'Commission the plant room','Follow the accepted preparation and inspection steps.');
select set_config('test.chain.task', (select id::text from public.sbuild_work_assignments
 where project_id = current_setting('test.chain.project')::uuid), true);
select set_config('request.jwt.claim.sub',current_setting('test.chain.worker'),true);
insert into public.sbuild_work_assignment_acknowledgements (assignment_id) values (current_setting('test.chain.task')::uuid);
update public.sbuild_work_assignments set status = 'in_progress' where id = current_setting('test.chain.task')::uuid;
insert into public.sbuild_material_requests (id,project_id,zone_id,status)
values (current_setting('test.chain.request')::uuid,current_setting('test.chain.project')::uuid,
 current_setting('test.chain.zone')::uuid,'requested');

select set_config('request.jwt.claim.sub',current_setting('test.chain.first'),true);
do $$
declare
  pid uuid := current_setting('test.chain.project')::uuid;
  zone uuid := current_setting('test.chain.zone')::uuid;
  linked_request uuid := current_setting('test.chain.request')::uuid;
begin
  begin
    update public.sbuild_material_requests set status = 'approved' where id = linked_request;
    raise exception 'Foreman approved a purchase without director consent';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_record_inventory_once(gen_random_uuid(),pid,'receipt','Commissioning sealant','kg',10,zone,linked_request);
    raise exception 'Inventory receipt bypassed purchase approval';
  exception when invalid_parameter_value then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
update public.sbuild_material_requests set status = 'approved' where id = current_setting('test.chain.request')::uuid;
select set_config('request.jwt.claim.sub',current_setting('test.chain.first'),true);
do $$
declare
  pid uuid := current_setting('test.chain.project')::uuid;
  zone uuid := current_setting('test.chain.zone')::uuid;
  linked_request uuid := current_setting('test.chain.request')::uuid;
  receipt uuid;
begin
  receipt := public.sbuild_record_inventory_once('00000000-0000-4000-8000-000000009424',pid,
    'receipt','Commissioning sealant','kg',10,zone,linked_request,17);
  if public.sbuild_record_inventory_once('00000000-0000-4000-8000-000000009424',pid,
    'receipt','Commissioning sealant','kg',10,zone,linked_request,17) is distinct from receipt then
    raise exception 'Retried receipt duplicated a stock entry';
  end if;
  perform public.sbuild_record_inventory_once('00000000-0000-4000-8000-000000009425',pid,
    'issue','Commissioning sealant','kg',4,zone,linked_request);
  if not exists (select 1 from public.sbuild_material_request_progress p
    where p.request_id = linked_request and p.received_quantity = 10 and p.issued_quantity = 4)
    or (select sum(quantity) from public.sbuild_inventory_movements m where m.project_id = pid) is distinct from 6 then
    raise exception 'Approved tagged procurement did not reconcile from receipt to issue';
  end if;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.worker'),true);
insert into public.sbuild_work_reports (id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
values (current_setting('test.chain.report')::uuid,current_setting('test.chain.project')::uuid,current_setting('test.chain.zone')::uuid,
 auth.uid(),'submitted','2025-06-11','Uncorrected commissioning installation',4,'шт',125,410);
update public.sbuild_work_assignments set status = 'submitted', report_id = current_setting('test.chain.report')::uuid
where id = current_setting('test.chain.task')::uuid;

select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
select public.sbuild_set_work_photo_requirements(current_setting('test.chain.report')::uuid,false,false,false,false,true);
select public.sbuild_set_payroll_project_access(current_setting('test.chain.project')::uuid,current_setting('test.chain.accountant')::uuid,'accountant');
select public.sbuild_set_payroll_project_access(current_setting('test.chain.project')::uuid,current_setting('test.chain.first')::uuid,'approver');
select public.sbuild_grant_final_approval_delegation(current_setting('test.chain.delegation')::uuid,
 current_setting('test.chain.project')::uuid,current_setting('test.chain.delegate')::uuid,
 now() - interval '1 hour',now() + interval '1 hour','Synthetic coverage');

select set_config('request.jwt.claim.sub',current_setting('test.chain.first'),true);
update public.sbuild_work_reports set status = 'foreman_approved', foreman_approved_by = auth.uid()
where id = current_setting('test.chain.report')::uuid;

select set_config('request.jwt.claim.sub',current_setting('test.chain.delegate'),true);
do $$ begin
  begin
    perform public.sbuild_finalize_work_report(current_setting('test.chain.report')::uuid);
    raise exception 'Delegation bypassed the actual during-photo trigger';
  exception when check_violation then
    if sqlerrm <> 'A registered during-work photo is required for final approval' then raise; end if;
  end;
  if exists (select 1 from public.sbuild_work_report_final_approvals where report_id = current_setting('test.chain.report')::uuid) then
    raise exception 'A denied finalization wrote approval history';
  end if;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.worker'),true);
insert into storage.objects (bucket_id,name,owner_id,metadata)
values ('sbuild-work-photos',current_setting('test.chain.photo'),auth.uid()::text,'{"mimetype":"image/jpeg","size":1000}');
select public.sbuild_register_work_photo(current_setting('test.chain.report')::uuid,current_setting('test.chain.photo'),'during','Synthetic photo');
insert into public.sbuild_quality_checklists (id,project_id,zone_id,report_id,items,status,created_by)
values (current_setting('test.chain.checklist')::uuid,current_setting('test.chain.project')::uuid,
 current_setting('test.chain.zone')::uuid,current_setting('test.chain.report')::uuid,
 '[{"text":"Inspect the completed installation","done":true}]','submitted',auth.uid());

select set_config('request.jwt.claim.sub',current_setting('test.chain.delegate'),true);
do $$ begin
  begin
    perform public.sbuild_finalize_work_report(current_setting('test.chain.report')::uuid);
    raise exception 'Pending checklist did not block finalization';
  exception when check_violation then
    if sqlerrm <> 'Approve all linked quality checklists before final work approval' then raise; end if;
  end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.chain.first'),true);
update public.sbuild_quality_checklists set status = 'approved'
where id = current_setting('test.chain.checklist')::uuid;

-- Return the same report after technical review without detaching the assignment or accepting a stale approval.
do $$
declare
  target_report constant uuid := current_setting('test.chain.report')::uuid;
begin
  begin
    perform public.sbuild_return_work_report(target_report,E' \t\n ');
    raise exception 'A technical reviewer returned the report without providing a reason';
  exception when check_violation then
    if sqlerrm <> 'Enter a return reason of 1–1000 characters' then raise; end if;
  end;
  if not exists (select 1 from public.sbuild_work_reports where id = target_report and status = 'foreman_approved') then
    raise exception 'The rejected return changed the report status';
  end if;
  if public.sbuild_return_work_report(target_report,'Exclude the unfinished unit') is distinct from true then
    raise exception 'The authorized reviewer could not return the report';
  end if;
  if public.sbuild_return_work_report(target_report,'Duplicate private reason') is distinct from false then
    raise exception 'Retry returned the same report twice';
  end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.chain.worker'),true);
do $$
declare
  target_report constant uuid := current_setting('test.chain.report')::uuid;
begin
  if not exists (select 1 from public.sbuild_work_reports r
    where r.id = target_report and r.status = 'returned' and r.return_reason = 'Exclude the unfinished unit') then
    raise exception 'The assignee could not read the return reason for their report';
  end if;
  if public.sbuild_resubmit_work_report(target_report,'Commissioning installation',3) is distinct from true then
    raise exception 'The assignee could not resubmit the report';
  end if;
  if public.sbuild_resubmit_work_report(target_report,'Duplicate resubmission',3) is distinct from false then
    raise exception 'A retry resubmitted the report a second time';
  end if;
  if not exists (select 1 from public.sbuild_work_assignments a
    where a.id = current_setting('test.chain.task')::uuid and a.report_id = target_report and a.status = 'submitted')
    or not exists (select 1 from public.sbuild_work_photos p
      where p.report_id = target_report and p.storage_path = current_setting('test.chain.photo'))
    or not exists (select 1 from storage.objects where name = current_setting('test.chain.photo')) then
    raise exception 'Correcting the report lost the existing assignment or private work evidence';
  end if;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.delegate'),true);
do $$
begin
  begin
    perform public.sbuild_finalize_work_report(current_setting('test.chain.report')::uuid);
    raise exception 'The previous first-stage approval survived resubmission';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.first'),true);
update public.sbuild_work_reports set status = 'foreman_approved', foreman_approved_by = auth.uid()
where id = current_setting('test.chain.report')::uuid;

select set_config('request.jwt.claim.sub',current_setting('test.chain.delegate'),true);
do $$
declare
  rid uuid := current_setting('test.chain.report')::uuid;
begin
  if public.sbuild_finalize_work_report(rid) is distinct from true then raise exception 'Delegated finalization failed'; end if;
  if public.sbuild_finalize_work_report(rid) is distinct from true then raise exception 'Delegated retry failed'; end if;
  if (select count(*) from public.sbuild_work_report_final_approvals where report_id = rid and approved_by = auth.uid()
    and delegation_id = current_setting('test.chain.delegation')::uuid) <> 1 then
    raise exception 'Delegated finalization did not leave a single scoped evidence record';
  end if;
  begin
    perform public.sbuild_review_weekly_payroll(current_setting('test.chain.project')::uuid,
      current_setting('test.chain.worker')::uuid,'2025-06-09',0,'approve','No payroll duty');
    raise exception 'Report delegation also allowed payroll approval';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
do $$ begin
  begin
    perform public.sbuild_record_weekly_payout(current_setting('test.chain.project')::uuid,
      current_setting('test.chain.worker')::uuid,'2025-06-09');
    raise exception 'Final report approval alone authorized a payout';
  exception when check_violation then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.chain.accountant'),true);
select public.sbuild_review_weekly_payroll(current_setting('test.chain.project')::uuid,
 current_setting('test.chain.worker')::uuid,'2025-06-09',0,'account_review','Verified approved staged work');
select set_config('request.jwt.claim.sub',current_setting('test.chain.first'),true);
select public.sbuild_review_weekly_payroll(current_setting('test.chain.project')::uuid,
 current_setting('test.chain.worker')::uuid,'2025-06-09',1,'approve','Independently approved');

select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
do $$
declare
  pid uuid := current_setting('test.chain.project')::uuid;
  worker uuid := current_setting('test.chain.worker')::uuid;
  payment uuid := public.sbuild_record_weekly_payout(pid,worker,'2025-06-09');
begin
  if payment is null or not exists (
    select 1 from public.sbuild_weekly_payouts where id = payment and amount = 375 and status = 'paid'
  ) then raise exception 'Reviewed payout did not preserve the server amount'; end if;
  if public.sbuild_record_weekly_payout(pid,worker,'2025-06-09') is distinct from payment then
    raise exception 'Reviewed payout retry created a new record';
  end if;
  perform set_config('test.chain.payout',payment::text,true);
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.accountant'),true);
select public.sbuild_propose_payroll_correction(current_setting('test.chain.project')::uuid,
 current_setting('test.chain.payout')::uuid,current_setting('test.chain.correction')::uuid,2500,'Synthetic approved addition');
select set_config('request.jwt.claim.sub',current_setting('test.chain.first'),true);
select public.sbuild_decide_payroll_correction(current_setting('test.chain.project')::uuid,
 current_setting('test.chain.correction')::uuid,1,true,'Independent correction review');

select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
insert into public.sbuild_client_report_charges (id,project_id,charge_date,kind,description,amount_cents)
values ('00000000-0000-4000-8000-000000009426',current_setting('test.chain.project')::uuid,
 '2025-06-11','material','Approved commissioning materials',12000);

set local role service_role;
do $$ begin
  if public.sbuild_capture_client_report_week('2025-06-09',current_setting('test.chain.project')::uuid) <> 1 then
    raise exception 'The delegated approval did not reach the customer snapshot';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
do $$
declare
  pid uuid := current_setting('test.chain.project')::uuid;
  journal jsonb := public.sbuild_payroll_correction_journal(pid,'2025-06-09');
begin
  if (journal #>> '{items,0,paid_amount_cents}')::numeric is distinct from 37500
    or (journal #>> '{items,0,adjustment_cents}')::numeric is distinct from 2500
    or (journal #>> '{items,0,net_cents}')::numeric is distinct from 40000
    or (select amount from public.sbuild_weekly_payouts where id = current_setting('test.chain.payout')::uuid) is distinct from 375 then
    raise exception 'Approved correction rewrote historical payout or journal totals';
  end if;
  if not exists (select 1 from public.sbuild_client_report_snapshots where project_id = pid
    and report = '{
      "project":"Synthetic commissioning","period":{"start":"2025-06-09","end":"2025-06-15"},
      "groups":[["Plant room",[{"date":"2025-06-11","description":"Commissioning installation","quantity":"3","unit":"шт","subtotal":123000}]]],
      "knownTotal":123000,"unpricedCount":0,
      "charges":[{"date":"2025-06-11","kind":"material","description":"Approved commissioning materials","subtotal":12000}]
    }'::jsonb) then
    raise exception 'The client snapshot changed the approved figures or leaked internal payroll data';
  end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.sbuild_work_assignments t where t.id = current_setting('test.chain.task')::uuid
    and t.status = 'submitted' and t.report_id = current_setting('test.chain.report')::uuid)
    or not exists (select 1 from public.sbuild_quality_checklist_review_events e
      where e.checklist_id = current_setting('test.chain.checklist')::uuid and e.to_status = 'approved'
        and e.actor_id = current_setting('test.chain.first')::uuid)
    or not exists (select 1 from public.sbuild_audit_log a
      where a.entity_table = 'sbuild_material_requests' and a.entity_id = current_setting('test.chain.request')::uuid
        and a.actor_id = current_setting('test.chain.owner')::uuid and a.details->>'current' = 'approved') then
    raise exception 'The staged assignment, review or procurement audit chain lost its trace';
  end if;
  if (select count(*) from public.sbuild_work_report_return_events e
      where e.report_id = current_setting('test.chain.report')::uuid) <> 2
    or not exists (select 1 from public.sbuild_work_report_return_events e
      where e.report_id = current_setting('test.chain.report')::uuid and e.action = 'returned'
        and e.actor_id = current_setting('test.chain.first')::uuid and e.previous_status = 'foreman_approved'
        and e.reason = 'Exclude the unfinished unit')
    or not exists (select 1 from public.sbuild_work_report_return_events e
      where e.report_id = current_setting('test.chain.report')::uuid and e.action = 'resubmitted'
        and e.actor_id = current_setting('test.chain.worker')::uuid and e.previous_status = 'returned'
        and e.changes #>> '{before,quantity}' = '4' and e.changes #>> '{after,quantity}' = '3') then
    raise exception 'The completed production chain lost its report return or correction history';
  end if;
end $$;

-- Verify the committed-workflow queue path without sending through a provider.
set local role service_role;
do $$
declare
  target_report constant uuid := current_setting('test.chain.report')::uuid;
  notice record;
begin
  select claim.* into strict notice from sbuild_private.claim_project_notifications(100) claim
  where claim.entity_type = 'report' and claim.entity_id = target_report and claim.payload->>'status' = 'returned';
  if notice.project_id is distinct from current_setting('test.chain.project')::uuid
    or notice.recipient_id is distinct from current_setting('test.chain.worker')::uuid
    or notice.audience is distinct from 'direct' or notice.attempts is distinct from 1::smallint
    or notice.event_version is distinct from 3::bigint or notice.payload_version is distinct from 1::smallint
    or notice.payload is distinct from '{"status":"returned","previous_status":"foreman_approved"}'::jsonb then
    raise exception 'Return notification lost its intended worker, source status or private payload boundary';
  end if;
  if public.sbuild_telegram_is_report_return(notice.event_id,notice.lease_token) is distinct from true
    or public.sbuild_telegram_is_report_return(notice.event_id,gen_random_uuid()) is distinct from false then
    raise exception 'The fixed report return notice requires a matching current lease';
  end if;
  if sbuild_private.settle_project_notification(notice.event_id,notice.lease_token,true) is distinct from true then
    raise exception 'The service could not settle the return notification';
  end if;
  if exists (select 1 from sbuild_private.claim_project_notifications(100) claim
    where claim.entity_type = 'report' and claim.entity_id = target_report and claim.payload->>'status' = 'returned') then
    raise exception 'A settled return notification was claimed again';
  end if;
end $$;
reset role;
do $$
begin
  if (select count(*) from sbuild_private.project_notification_events event
    where event.entity_type = 'report' and event.entity_id = current_setting('test.chain.report')::uuid
      and event.payload->>'status' = 'returned' and event.state = 'completed') <> 1
    or exists (select 1 from sbuild_private.project_notification_events event
      where event.entity_type = 'report' and event.entity_id = current_setting('test.chain.report')::uuid
        and (event.payload::text like '%Exclude the unfinished unit%' or event.payload::text like '%Duplicate private reason%')) then
    raise exception 'The return reason escaped private report history or the queue duplicated the event';
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
do $$
declare
  report constant uuid := current_setting('test.chain.report')::uuid;
begin
  assert exists (select 1 from public.sbuild_work_report_history
    where report_id = report and actor_id = current_setting('test.chain.first')::uuid
      and changes->'status'->>'after' = 'foreman_approved');
  assert exists (select 1 from public.sbuild_work_report_history
    where report_id = report and changes->'status'->>'after' = 'returned'
      and changes->'return_reason'->>'after' = 'Exclude the unfinished unit');
  assert exists (select 1 from public.sbuild_work_report_history
    where report_id = report and actor_id = current_setting('test.chain.worker')::uuid
      and changes->'status'->>'before' = 'returned' and changes->'status'->>'after' = 'submitted');
  assert exists (select 1 from public.sbuild_work_report_history
    where report_id = report and actor_id = current_setting('test.chain.delegate')::uuid
      and changes->'status'->>'after' = 'owner_approved');
  perform set_config('request.jwt.claim.sub',current_setting('test.chain.worker'),true);
  assert not exists (select 1 from public.sbuild_work_report_history where report_id = report);
end;
$$;
reset role;
\ir direct-payroll-chain.sql
rollback;
