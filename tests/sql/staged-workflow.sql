begin;
select set_config('sbuild_test.project', '00000000-0000-4000-8000-000000005001', true);
select set_config('sbuild_test.zone', '00000000-0000-4000-8000-000000005002', true);
select set_config('sbuild_test.report', '00000000-0000-4000-8000-000000005003', true);
select set_config('sbuild_test.owner', '00000000-0000-4000-8000-000000005004', true);
select set_config('sbuild_test.author', '00000000-0000-4000-8000-000000005005', true);
select set_config('sbuild_test.successor', '00000000-0000-4000-8000-000000005006', true);
select set_config('sbuild_test.photo_root', current_setting('sbuild_test.project') || '/' || current_setting('sbuild_test.report') || '/', true);

insert into public.sbuild_projects (id, name) values (current_setting('sbuild_test.project')::uuid, 'Staged acceptance');
insert into public.sbuild_profiles values
 (current_setting('sbuild_test.owner')::uuid, 'Director', 'owner', true),
 (current_setting('sbuild_test.author')::uuid, 'First installer', 'worker', true),
 (current_setting('sbuild_test.successor')::uuid, 'Next specialist', 'worker', true);
insert into public.sbuild_project_members values
 (current_setting('sbuild_test.project')::uuid, current_setting('sbuild_test.author')::uuid),
 (current_setting('sbuild_test.project')::uuid, current_setting('sbuild_test.successor')::uuid);
insert into public.sbuild_zones (id, project_id, name)
values (current_setting('sbuild_test.zone')::uuid, current_setting('sbuild_test.project')::uuid, 'Room 3');

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.owner'), true);
insert into public.sbuild_work_assignments (project_id, zone_id, assigned_to, title, instruction_text) values
 (current_setting('sbuild_test.project')::uuid, current_setting('sbuild_test.zone')::uuid,
  current_setting('sbuild_test.author')::uuid, 'Acceptance first task', 'Photograph concealed work before covering it.'),
 (current_setting('sbuild_test.project')::uuid, current_setting('sbuild_test.zone')::uuid,
  current_setting('sbuild_test.successor')::uuid, 'Acceptance successor task', 'Take an independent verification photo.');
select set_config('sbuild_test.first_task',
  (select id::text from public.sbuild_work_assignments where title = 'Acceptance first task'), true);
select set_config('sbuild_test.next_task',
  (select id::text from public.sbuild_work_assignments where title = 'Acceptance successor task'), true);
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.author'), true);
insert into public.sbuild_work_assignment_acknowledgements (assignment_id)
values (current_setting('sbuild_test.first_task')::uuid);
update public.sbuild_work_assignments set status = 'in_progress' where id = current_setting('sbuild_test.first_task')::uuid;

-- Existing production report creation and the foreman transition are fixture inputs.
reset role;
insert into public.sbuild_work_reports (
  id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate
) values (
  current_setting('sbuild_test.report')::uuid, current_setting('sbuild_test.project')::uuid,
  current_setting('sbuild_test.zone')::uuid, current_setting('sbuild_test.author')::uuid,
  'submitted', '2025-06-11', 'Approved installation', 2.5, 'm²', 120, 480
);
set local role authenticated;
update public.sbuild_work_assignments set status = 'submitted', report_id = current_setting('sbuild_test.report')::uuid
where id = current_setting('sbuild_test.first_task')::uuid;
reset role;
update public.sbuild_work_reports set status = 'foreman_approved' where id = current_setting('sbuild_test.report')::uuid;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.owner'), true);
select public.sbuild_set_work_photo_requirements(current_setting('sbuild_test.report')::uuid, false, false, true, true);
select public.sbuild_assign_work_photo_recheck(current_setting('sbuild_test.report')::uuid, current_setting('sbuild_test.next_task')::uuid);
do $$
declare
  pid uuid := current_setting('sbuild_test.project')::uuid;
begin
  if not exists (select 1 from public.sbuild_owner_daily_summary('2025-06-11', pid) s
      where s.reports_waiting_owner = 1 and s.open_tasks = 1) then
    raise exception 'The task and report stages cannot be reconciled in the owner summary';
  end if;
  if exists (select 1 from public.sbuild_weekly_payout_summary(pid, '2025-06-09') w where w.earned_amount > 0) then
    raise exception 'Non-final reports affect weekly payroll';
  end if;
  begin
    perform public.sbuild_record_weekly_payout(pid, current_setting('sbuild_test.author')::uuid, '2025-06-09');
    raise exception 'Payment recorded before final report approval';
  exception when check_violation then null;
  end;
end;
$$;

-- Use a savepoint so the pre-approval test cannot freeze the actual acceptance snapshot.
savepoint before_snapshot;
set local role service_role;
select public.sbuild_capture_client_report_week('2025-06-09', current_setting('sbuild_test.project')::uuid);
set local role authenticated;
do $$ begin
  if not exists (select 1 from public.sbuild_client_report_snapshots
    where project_id = current_setting('sbuild_test.project')::uuid and report->'groups' = '[]'::jsonb) then
    raise exception 'The client snapshot published unapproved work';
  end if;
end $$;
rollback to before_snapshot;
reset role;
do $$ begin
  begin
    update public.sbuild_work_reports set status = 'owner_approved' where id = current_setting('sbuild_test.report')::uuid;
    raise exception 'Final report approval bypassed repeat-photo verification';
  exception when check_violation then null;
  end;
  if exists (select 1 from sbuild_private.project_notification_events
    where entity_type = 'report' and entity_id = current_setting('sbuild_test.report')::uuid
      and payload->>'status' = 'owner_approved') then
    raise exception 'Failed final approval reached the transactional outbox';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.author'), true);
insert into storage.objects (bucket_id, name, owner_id, metadata)
values ('sbuild-work-photos', current_setting('sbuild_test.photo_root') || '00000000-0000-4000-8000-000000005101.jpg',
        auth.uid()::text, '{"mimetype":"image/jpeg","size":1000}');
select public.sbuild_register_work_photo(current_setting('sbuild_test.report')::uuid,
  current_setting('sbuild_test.photo_root') || '00000000-0000-4000-8000-000000005101.jpg', 'hidden_before_close', '');
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.successor'), true);
insert into storage.objects (bucket_id, name, owner_id, metadata)
values ('sbuild-work-photos', current_setting('sbuild_test.photo_root') || '00000000-0000-4000-8000-000000005102.jpg',
        auth.uid()::text, '{"mimetype":"image/jpeg","size":1000}');
select set_config('sbuild_test.proof', public.sbuild_submit_work_photo_recheck(current_setting('sbuild_test.report')::uuid,
  current_setting('sbuild_test.photo_root') || '00000000-0000-4000-8000-000000005102.jpg', 'Independent verification')::text, true);
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.owner'), true);
select public.sbuild_review_work_photo_recheck(current_setting('sbuild_test.report')::uuid,
  current_setting('sbuild_test.proof')::uuid, true, '');

reset role;
update public.sbuild_work_reports set status = 'owner_approved' where id = current_setting('sbuild_test.report')::uuid;
update public.sbuild_work_reports set status = 'owner_approved' where id = current_setting('sbuild_test.report')::uuid;

set local role service_role;
do $$
declare
  pid uuid := current_setting('sbuild_test.project')::uuid;
  rid uuid := current_setting('sbuild_test.report')::uuid;
begin
  if public.sbuild_capture_client_report_week('2025-06-09', pid) <> 1 then
    raise exception 'Finalized report did not produce a weekly client snapshot';
  end if;
  if (select count(*) from sbuild_private.claim_project_notifications(100) q where q.entity_type = 'report'
    and q.entity_id = rid and q.recipient_id = current_setting('sbuild_test.author')::uuid and q.audience = 'direct'
    and q.payload = '{"previous_status":"foreman_approved","status":"owner_approved"}'::jsonb) <> 1 then
    raise exception 'Final approval did not queue exactly one private notification for the author';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  pid uuid := current_setting('sbuild_test.project')::uuid;
  worker uuid := current_setting('sbuild_test.author')::uuid;
  payment uuid := public.sbuild_record_weekly_payout(pid, worker, '2025-06-09');
begin
  if not exists (select 1 from public.sbuild_weekly_payouts where id = payment and amount = 300 and status = 'paid') then
    raise exception 'The finalized report did not make the worker payout available';
  end if;
  if not exists (select 1 from public.sbuild_client_report_snapshots where project_id = pid and report = '{
    "project":"Staged acceptance","period":{"start":"2025-06-09","end":"2025-06-15"},
    "groups":[["Room 3",[{"date":"2025-06-11","description":"Approved installation","quantity":"2.5","unit":"m²","subtotal":120000}]]],
    "knownTotal":120000,"unpricedCount":0
  }'::jsonb) then
    raise exception 'The client snapshot contains the wrong values or exposes internal metadata';
  end if;
  if not exists (select 1 from public.sbuild_owner_daily_summary('2025-06-11', pid) s
      where s.reports_waiting_owner = 0 and s.open_tasks = 1) then
    raise exception 'Accepted closure was not reflected in the owner summary';
  end if;
end;
$$;
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.successor'), true);
do $$
declare
  pid uuid := current_setting('sbuild_test.project')::uuid;
begin
  if exists (select 1 from public.sbuild_client_report_snapshots where project_id = pid)
    or exists (select 1 from public.sbuild_weekly_payout_summary(pid, '2025-06-09') w
      where w.worker_id = current_setting('sbuild_test.author')::uuid)
    or exists (select 1 from public.sbuild_weekly_payouts where project_id = pid) then
    raise exception 'The successor can see private client or payroll data';
  end if;
  begin
    perform sbuild_private.claim_project_notifications(100);
    raise exception 'Reviewer can claim the service-only notification outbox';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
