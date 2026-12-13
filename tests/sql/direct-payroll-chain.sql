-- Included inside delegated-payroll-chain.sql's rollback-only transaction.
-- A second synthetic site uses the direct route without sharing any A-site roles.
select set_config('test.chain.direct_project','00000000-0000-4000-8000-000000009501',true);
select set_config('test.chain.direct_zone','00000000-0000-4000-8000-000000009502',true);
select set_config('test.chain.direct_report','00000000-0000-4000-8000-000000009503',true);
select set_config('test.chain.direct_worker','00000000-0000-4000-8000-000000009511',true);
select set_config('test.chain.successor','00000000-0000-4000-8000-000000009512',true);
select set_config('test.chain.direct_accountant','00000000-0000-4000-8000-000000009513',true);
select set_config('test.chain.direct_checklist','00000000-0000-4000-8000-000000009514',true);
select set_config('test.chain.direct_path',current_setting('test.chain.direct_project') || '/' ||
  current_setting('test.chain.direct_report') || '/',true);

insert into public.sbuild_projects (id,name)
values (current_setting('test.chain.direct_project')::uuid,'Synthetic direct site');
insert into public.sbuild_zones (id,project_id,name)
values (current_setting('test.chain.direct_zone')::uuid,current_setting('test.chain.direct_project')::uuid,'Utility room');
insert into public.sbuild_profiles values
 (current_setting('test.chain.direct_worker')::uuid,'Direct installer','worker',true),
 (current_setting('test.chain.successor')::uuid,'Successor specialist','worker',true),
 (current_setting('test.chain.direct_accountant')::uuid,'Direct site accountant','accountant',true);
insert into public.sbuild_project_members
select current_setting('test.chain.direct_project')::uuid,current_setting(actor)::uuid
from unnest(array['test.chain.direct_worker','test.chain.successor','test.chain.direct_accountant']) actor;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
select public.sbuild_set_work_approval_route(current_setting('test.chain.direct_project')::uuid,'direct','Synthetic direct route');
select public.sbuild_set_payroll_project_access(current_setting('test.chain.direct_project')::uuid,
 current_setting('test.chain.direct_accountant')::uuid,'accountant');
insert into public.sbuild_work_assignments (project_id,zone_id,assigned_to,title,instruction_text)
select current_setting('test.chain.direct_project')::uuid,current_setting('test.chain.direct_zone')::uuid,
  current_setting(actor)::uuid,label,'Document the concealed installation before closure.'
from (values ('test.chain.direct_worker','Direct installation'),('test.chain.successor','Direct successor')) v(actor,label);
select set_config('test.chain.direct_task',(select id::text from public.sbuild_work_assignments
  where project_id = current_setting('test.chain.direct_project')::uuid and title = 'Direct installation'),true);
select set_config('test.chain.successor_task',(select id::text from public.sbuild_work_assignments
  where project_id = current_setting('test.chain.direct_project')::uuid and title = 'Direct successor'),true);
select set_config('request.jwt.claim.sub',current_setting('test.chain.direct_worker'),true);
insert into public.sbuild_work_assignment_acknowledgements (assignment_id) values (current_setting('test.chain.direct_task')::uuid);
update public.sbuild_work_assignments set status = 'in_progress' where id = current_setting('test.chain.direct_task')::uuid;
insert into public.sbuild_work_reports (id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
values (current_setting('test.chain.direct_report')::uuid,current_setting('test.chain.direct_project')::uuid,
 current_setting('test.chain.direct_zone')::uuid,auth.uid(),'submitted','2025-06-12','Direct installation',2,'шт',98,300);
update public.sbuild_work_assignments set status = 'submitted', report_id = current_setting('test.chain.direct_report')::uuid
where id = current_setting('test.chain.direct_task')::uuid;

do $$ begin
  if exists (select 1 from public.sbuild_work_assignments where id = current_setting('test.chain.task')::uuid)
    or exists (select 1 from storage.objects where name = current_setting('test.chain.photo'))
    or exists (select 1 from public.sbuild_work_photos where report_id = current_setting('test.chain.report')::uuid) then
    raise exception 'An authenticated worker at the direct site read another site’s work or private photo';
  end if;
  begin
    perform client_rate from public.sbuild_work_reports where id = current_setting('test.chain.direct_report')::uuid;
    raise exception 'The direct-site worker read the customer rate for their own report';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
select public.sbuild_set_work_photo_requirements(current_setting('test.chain.direct_report')::uuid,false,false,true,true,false);
select public.sbuild_assign_work_photo_recheck(current_setting('test.chain.direct_report')::uuid,
 current_setting('test.chain.successor_task')::uuid);

select set_config('request.jwt.claim.sub',current_setting('test.chain.direct_worker'),true);
insert into storage.objects (bucket_id,name,owner_id,metadata)
values ('sbuild-work-photos',current_setting('test.chain.direct_path') || '00000000-0000-4000-8000-000000009521.jpg',
 auth.uid()::text,'{"mimetype":"image/jpeg","size":1000}');
select public.sbuild_register_work_photo(current_setting('test.chain.direct_report')::uuid,
 current_setting('test.chain.direct_path') || '00000000-0000-4000-8000-000000009521.jpg','hidden_before_close','Original evidence');
insert into public.sbuild_quality_checklists (id,project_id,zone_id,report_id,items,status,created_by)
values (current_setting('test.chain.direct_checklist')::uuid,current_setting('test.chain.direct_project')::uuid,
 current_setting('test.chain.direct_zone')::uuid,current_setting('test.chain.direct_report')::uuid,
 '[{"text":"Inspect the concealed installation","done":true}]','submitted',auth.uid());

select set_config('request.jwt.claim.sub',current_setting('test.chain.successor'),true);
insert into storage.objects (bucket_id,name,owner_id,metadata)
values ('sbuild-work-photos',current_setting('test.chain.direct_path') || '00000000-0000-4000-8000-000000009522.jpg',
 auth.uid()::text,'{"mimetype":"image/jpeg","size":1000}');
select set_config('test.chain.direct_proof',public.sbuild_submit_work_photo_recheck(current_setting('test.chain.direct_report')::uuid,
 current_setting('test.chain.direct_path') || '00000000-0000-4000-8000-000000009522.jpg','Independent evidence')::text,true);

select set_config('request.jwt.claim.sub',current_setting('test.chain.delegate'),true);
do $$ begin
  if public.sbuild_can_finalize_work_report(current_setting('test.chain.direct_report')::uuid) then
    raise exception 'Delegation from the two-stage project crossed into the direct site';
  end if;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
update public.sbuild_quality_checklists set status = 'approved'
where id = current_setting('test.chain.direct_checklist')::uuid;
do $$ begin
  begin
    perform public.sbuild_finalize_work_report(current_setting('test.chain.direct_report')::uuid);
    raise exception 'Direct approval ignored the unaccepted successor photo';
  exception when check_violation then
    if sqlerrm <> 'The successor’s hidden-work photo must be approved before final closure' then raise; end if;
  end;
  if exists (select 1 from public.sbuild_work_report_final_approvals
    where report_id = current_setting('test.chain.direct_report')::uuid) then
    raise exception 'Blocked direct approval left an audit record';
  end if;
  if not exists (select 1 from public.sbuild_work_assignments operation
      join public.sbuild_work_reports report on report.id = operation.report_id
      where operation.id = current_setting('test.chain.direct_task')::uuid and report.status = 'submitted')
    or not exists (select 1 from public.sbuild_work_assignments operation
      where operation.id = current_setting('test.chain.successor_task')::uuid and operation.status = 'assigned'
        and operation.report_id is null) then
    raise exception 'Blocked approval changed either operation in the shared zone';
  end if;
end $$;
select public.sbuild_review_work_photo_recheck(current_setting('test.chain.direct_report')::uuid,
 current_setting('test.chain.direct_proof')::uuid,true,'Accepted by director');
do $$ begin
  if public.sbuild_finalize_work_report(current_setting('test.chain.direct_report')::uuid) is distinct from true then
    raise exception 'Direct approval failed with accepted evidence';
  end if;
  if not exists (select 1 from public.sbuild_work_report_final_approvals
      where report_id = current_setting('test.chain.direct_report')::uuid
        and approval_route = 'direct' and delegation_id is null and approved_by = auth.uid())
    or not exists (select 1 from public.sbuild_work_report_final_approvals
      where report_id = current_setting('test.chain.report')::uuid and approval_route = 'two_stage') then
    raise exception 'The two sites did not retain distinct final approval routes';
  end if;
  if not exists (select 1 from public.sbuild_work_assignments operation
      join public.sbuild_work_reports report on report.id = operation.report_id
      where operation.id = current_setting('test.chain.direct_task')::uuid
        and operation.status = 'submitted' and report.status = 'owner_approved')
    or not exists (select 1 from public.sbuild_work_assignments operation
      where operation.id = current_setting('test.chain.successor_task')::uuid and operation.status = 'assigned'
        and operation.report_id is null and operation.zone_id = current_setting('test.chain.direct_zone')::uuid) then
    raise exception 'Approval did not close only the operation attached to the approved report';
  end if;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.direct_worker'),true);
do $$ begin
  begin
    update public.sbuild_work_assignments set status = 'in_progress',report_id = null
    where id = current_setting('test.chain.direct_task')::uuid;
    raise exception 'An assignee detached the final report and reopened the completed work';
  exception when check_violation then
    if sqlerrm <> 'Invalid assignment status transition' then raise; end if;
  end;
end $$;

select set_config('request.jwt.claim.sub',current_setting('test.chain.accountant'),true);
do $$ begin
  begin
    perform public.sbuild_review_weekly_payroll(current_setting('test.chain.direct_project')::uuid,
     current_setting('test.chain.direct_worker')::uuid,'2025-06-09',0,'account_review','Foreign payroll');
    raise exception 'A payroll grant crossed project boundaries';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.chain.direct_accountant'),true);
select public.sbuild_review_weekly_payroll(current_setting('test.chain.direct_project')::uuid,
 current_setting('test.chain.direct_worker')::uuid,'2025-06-09',0,'account_review','Verified direct site work');
select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
select public.sbuild_review_weekly_payroll(current_setting('test.chain.direct_project')::uuid,
 current_setting('test.chain.direct_worker')::uuid,'2025-06-09',1,'approve','Approved direct site payroll');
select public.sbuild_record_weekly_payout(current_setting('test.chain.direct_project')::uuid,
 current_setting('test.chain.direct_worker')::uuid,'2025-06-09');

set local role service_role;
do $$ begin
  if public.sbuild_capture_client_report_week('2025-06-09',current_setting('test.chain.direct_project')::uuid) <> 1 then
    raise exception 'Direct approval did not reach the customer snapshot';
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.chain.owner'),true);
do $$
declare
  direct_project constant uuid := current_setting('test.chain.direct_project')::uuid;
begin
  if not exists (select 1 from public.sbuild_owner_work_report_rates(direct_project)
      where id = current_setting('test.chain.direct_report')::uuid and client_rate = 300) then
    raise exception 'The director lost access to the approved customer rate after applying the column restriction';
  end if;
  if not exists (select 1 from public.sbuild_weekly_payouts where project_id = direct_project
      and worker_id = current_setting('test.chain.direct_worker')::uuid and amount = 196 and status = 'paid')
    or not exists (select 1 from public.sbuild_client_report_snapshots where project_id = direct_project
      and report = '{
        "project":"Synthetic direct site","period":{"start":"2025-06-09","end":"2025-06-15"},
        "groups":[["Utility room",[{"date":"2025-06-12","description":"Direct installation","quantity":"2","unit":"шт","subtotal":60000}]]],
        "knownTotal":60000,"unpricedCount":0
      }'::jsonb) then
    raise exception 'Direct-site accounting and client snapshot did not keep their scoped amounts';
  end if;
end $$;
reset role;
