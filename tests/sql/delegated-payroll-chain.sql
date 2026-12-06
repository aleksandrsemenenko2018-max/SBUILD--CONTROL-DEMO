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
select set_config('request.jwt.claim.sub',current_setting('test.chain.worker'),true);
insert into public.sbuild_work_reports (id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
values (current_setting('test.chain.report')::uuid,current_setting('test.chain.project')::uuid,current_setting('test.chain.zone')::uuid,
 auth.uid(),'submitted','2025-06-11','Commissioning installation',3,'шт',125,410);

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
      "knownTotal":123000,"unpricedCount":0
    }'::jsonb) then
    raise exception 'The client snapshot changed the approved figures or leaked internal payroll data';
  end if;
end $$;
rollback;
