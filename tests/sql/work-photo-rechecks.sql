begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000004001'),
 ('00000000-0000-4000-8000-000000004002');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000004101', 'Director', 'owner', true),
 ('00000000-0000-4000-8000-000000004102', 'Predecessor', 'worker', true),
 ('00000000-0000-4000-8000-000000004103', 'Successor', 'worker', true),
 ('00000000-0000-4000-8000-000000004104', 'Other foreman', 'foreman', true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000004001', '00000000-0000-4000-8000-000000004102'),
 ('00000000-0000-4000-8000-000000004001', '00000000-0000-4000-8000-000000004103'),
 ('00000000-0000-4000-8000-000000004002', '00000000-0000-4000-8000-000000004104');
insert into public.sbuild_zones (id, project_id, name) values
 ('00000000-0000-4000-8000-000000004201', '00000000-0000-4000-8000-000000004001', 'Room A'),
 ('00000000-0000-4000-8000-000000004202', '00000000-0000-4000-8000-000000004001', 'Room B'),
 ('00000000-0000-4000-8000-000000004203', '00000000-0000-4000-8000-000000004002', 'Other project');
insert into public.sbuild_work_reports (id, zone_id, project_id, worker_id, status)
values ('00000000-0000-4000-8000-000000004301', '00000000-0000-4000-8000-000000004201',
 '00000000-0000-4000-8000-000000004001', '00000000-0000-4000-8000-000000004102', 'foreman_approved');
select set_config('sbuild_test.report', '00000000-0000-4000-8000-000000004301', true);
select set_config('sbuild_test.path', '00000000-0000-4000-8000-000000004001/00000000-0000-4000-8000-000000004301/', true);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000004101', true);
insert into public.sbuild_work_assignments (project_id, zone_id, assigned_to, title, instruction_text) values
 ('00000000-0000-4000-8000-000000004001', '00000000-0000-4000-8000-000000004201',
  '00000000-0000-4000-8000-000000004103', 'Next task', 'Check the concealed work, then complete the handoff.'),
 ('00000000-0000-4000-8000-000000004001', '00000000-0000-4000-8000-000000004201',
  '00000000-0000-4000-8000-000000004102', 'Same worker', 'Check the concealed work, then complete the handoff.'),
 ('00000000-0000-4000-8000-000000004001', '00000000-0000-4000-8000-000000004202',
  '00000000-0000-4000-8000-000000004103', 'Different zone', 'Check the concealed work, then complete the handoff.');
select set_config('sbuild_test.next_task', (select id::text from public.sbuild_work_assignments where title = 'Next task'), true);
select public.sbuild_set_work_photo_requirements(current_setting('sbuild_test.report')::uuid, false, false, true, true);

do $$
declare
  rid uuid := current_setting('sbuild_test.report')::uuid;
  task record;
begin
  for task in select id from public.sbuild_work_assignments where title in ('Same worker', 'Different zone') loop
    begin
      perform public.sbuild_assign_work_photo_recheck(rid, task.id);
      raise exception 'Unrelated successor assignment was accepted';
    exception when check_violation then null;
    end;
  end loop;
  perform public.sbuild_assign_work_photo_recheck(rid, current_setting('sbuild_test.next_task')::uuid);
  perform public.sbuild_assign_work_photo_recheck(rid, current_setting('sbuild_test.next_task')::uuid);
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000004104', true);
do $$
begin
  if exists (select 1 from public.sbuild_work_photo_rechecks) then
    raise exception 'Other-project foreman can read handoff';
  end if;
  begin
    perform public.sbuild_assign_work_photo_recheck(current_setting('sbuild_test.report')::uuid, current_setting('sbuild_test.next_task')::uuid);
    raise exception 'Other-project foreman can assign a successor';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000004103', true);
do $$
begin
  if not exists (select 1 from public.sbuild_work_photo_rechecks where status = 'pending') then
    raise exception 'Successor cannot see assigned handoff';
  end if;
  begin
    insert into storage.objects values ('sbuild-work-photos',
      current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004401.jpg',
      auth.uid()::text, null, '{"mimetype":"image/jpeg","size":100}');
    raise exception 'Successor can upload before original evidence exists';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000004102', true);
insert into storage.objects values ('sbuild-work-photos',
  current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004401.jpg',
  auth.uid()::text, null, '{"mimetype":"image/jpeg","size":100}');
select public.sbuild_register_work_photo(current_setting('sbuild_test.report')::uuid,
  current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004401.jpg', 'hidden_before_close', '');
do $$
begin
  if exists (select 1 from public.sbuild_work_photo_rechecks) then
    raise exception 'Unassigned predecessor can read successor handoff';
  end if;
  insert into storage.objects values ('sbuild-work-photos',
    current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004402.jpg',
    auth.uid()::text, null, '{"mimetype":"image/jpeg","size":100}');
  begin
    perform public.sbuild_register_work_photo(current_setting('sbuild_test.report')::uuid,
      current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004402.jpg', 'hidden_recheck', '');
    raise exception 'Predecessor can certify their own work';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000004103', true);
do $$
declare
  rid uuid := current_setting('sbuild_test.report')::uuid;
  path text := current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004403.jpg';
  proof uuid;
begin
  if exists (select 1 from storage.objects where name = current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004401.jpg') then
    raise exception 'Successor can read the predecessor files';
  end if;
  insert into storage.objects values ('sbuild-work-photos', path, auth.uid()::text, null, '{"mimetype":"image/jpeg","size":100}');
  proof := public.sbuild_submit_work_photo_recheck(rid, path, 'inspection');
  if proof is null or public.sbuild_submit_work_photo_recheck(rid, path, 'inspection') is distinct from proof then
    raise exception 'Submission retry was not idempotent';
  end if;
  begin
    perform public.sbuild_review_work_photo_recheck(rid, proof, true, '');
    raise exception 'Successor can approve a recheck';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
begin
  begin
    update public.sbuild_work_reports set status = 'owner_approved' where id = current_setting('sbuild_test.report')::uuid;
    raise exception 'Closure was allowed before the photo was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.sbuild_work_reports set zone_id = '00000000-0000-4000-8000-000000004202'
    where id = current_setting('sbuild_test.report')::uuid;
    raise exception 'A linked report could move to another zone';
  exception when check_violation then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000004101', true);
select set_config('sbuild_test.first_proof', (select photo_id::text from public.sbuild_work_photo_rechecks), true);
select public.sbuild_review_work_photo_recheck(current_setting('sbuild_test.report')::uuid,
  current_setting('sbuild_test.first_proof')::uuid, false, 'Retake the edge of the room');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000004103', true);
insert into storage.objects values ('sbuild-work-photos',
  current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004404.jpg',
  auth.uid()::text, null, '{"mimetype":"image/jpeg","size":100}');
select public.sbuild_submit_work_photo_recheck(current_setting('sbuild_test.report')::uuid,
  current_setting('sbuild_test.path') || '00000000-0000-4000-8000-000000004404.jpg', 'retake');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000004101', true);
do $$
declare
  rid uuid := current_setting('sbuild_test.report')::uuid;
  current_photo uuid;
begin
  begin
    perform public.sbuild_review_work_photo_recheck(rid, current_setting('sbuild_test.first_proof')::uuid, true, '');
    raise exception 'Stale proof could be accepted';
  exception when check_violation then null;
  end;
  select photo_id into strict current_photo from public.sbuild_work_photo_rechecks;
  perform public.sbuild_review_work_photo_recheck(rid, current_photo, true, '');
  perform public.sbuild_review_work_photo_recheck(rid, current_photo, true, '');
end;
$$;

reset role;
update public.sbuild_work_reports set status = 'owner_approved' where id = current_setting('sbuild_test.report')::uuid;
do $$
begin
  if (select count(*) from public.sbuild_audit_log where entity_table = 'sbuild_work_photo_rechecks') <> 5 then
    raise exception 'Expected a single audit item per assign, submit, return, resubmit and accept';
  end if;
  if not exists (select 1 from public.sbuild_work_reports where id = current_setting('sbuild_test.report')::uuid and status = 'owner_approved') then
    raise exception 'Accepted recheck failed to allow final closure';
  end if;
end;
$$;
rollback;
