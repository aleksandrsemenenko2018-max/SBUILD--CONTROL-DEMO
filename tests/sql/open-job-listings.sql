-- Run with work-assignments and client-report-snapshot fixtures and the staged assignment and instruction migrations.
begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000008951','Scoped foreman','foreman',true),
 ('00000000-0000-4000-8000-000000008952','Second applicant','worker',true),
 ('00000000-0000-4000-8000-000000008953','Outside worker','worker',true),
 ('00000000-0000-4000-8000-000000008954','Inactive worker','worker',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000008951'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000008952'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000008954'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000008953');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_publish_open_job('00000000-0000-4000-8000-000000008956',
  '00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000923','Other project listing','Check the issued plans');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008951',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000901';
  zone constant uuid := '00000000-0000-4000-8000-000000000922';
  listing constant uuid := '00000000-0000-4000-8000-000000008955';
begin
  assert public.sbuild_publish_open_job(listing,project,zone,'  Replace cover  ',' Confirm isolated supply ','2027-01-11') = listing;
  assert public.sbuild_publish_open_job(listing,project,zone,'Replace cover','Confirm isolated supply','2027-01-11') = listing;
  begin
    perform public.sbuild_publish_open_job(gen_random_uuid(),project,zone,'Missing instructions',' ');
    raise exception 'A listing without instructions was accepted';
  exception when invalid_parameter_value then null; end;
  assert (select count(*) from public.sbuild_open_job_listings) = 1;
  assert not exists (select 1 from public.sbuild_work_assignments);
  begin
    perform public.sbuild_publish_open_job(gen_random_uuid(),project,'00000000-0000-4000-8000-000000000923','Foreign zone','Confirm work scope');
    raise exception 'A foreign zone was accepted';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_award_open_job('00000000-0000-4000-8000-000000008956',
      '00000000-0000-4000-8000-000000008953');
    raise exception 'Foreman awarded a foreign listing';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_award_open_job(listing,'00000000-0000-4000-8000-000000000912');
    raise exception 'A non-applicant was awarded the listing';
  exception when check_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008952',true);
select public.sbuild_express_open_job_interest('00000000-0000-4000-8000-000000008955');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
declare
  listing constant uuid := '00000000-0000-4000-8000-000000008955';
begin
  assert (select count(*) from public.sbuild_open_job_listings) = 1;
  assert public.sbuild_express_open_job_interest(listing) = listing;
  assert public.sbuild_express_open_job_interest(listing) = listing;
  assert (select count(*) from public.sbuild_open_job_interests) = 1;
  assert not exists (select 1 from public.sbuild_work_assignments);
  begin
    perform public.sbuild_express_open_job_interest('00000000-0000-4000-8000-000000008956');
    raise exception 'A worker applied on a foreign project';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_award_open_job(listing,auth.uid());
    raise exception 'A worker assigned the open job to themselves';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008954',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_open_job_listings);
  begin
    perform public.sbuild_express_open_job_interest('00000000-0000-4000-8000-000000008955');
    raise exception 'An inactive worker applied';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
delete from public.sbuild_project_members where
  project_id = '00000000-0000-4000-8000-000000000901' and user_id = '00000000-0000-4000-8000-000000008952';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008951',true);
do $$
declare
  listing constant uuid := '00000000-0000-4000-8000-000000008955';
  chosen constant uuid := '00000000-0000-4000-8000-000000000912';
  assignment uuid;
begin
  assert (select count(*) from public.sbuild_open_job_interests) = 2;
  begin
    perform public.sbuild_award_open_job(listing,'00000000-0000-4000-8000-000000008952');
    raise exception 'An applicant whose project access was revoked received the assignment';
  exception when check_violation then null; end;
  assignment := public.sbuild_award_open_job(listing,chosen);
  assert public.sbuild_award_open_job(listing,chosen) = assignment;
  assert (select count(*) from public.sbuild_work_assignments) = 1;
  assert exists (select 1 from public.sbuild_work_assignments where id = assignment
    and assigned_to = chosen and project_id = '00000000-0000-4000-8000-000000000901'
    and zone_id = '00000000-0000-4000-8000-000000000922' and due_on = '2027-01-11'
    and title = 'Replace cover' and instruction_text = 'Confirm isolated supply' and status = 'assigned' and assigned_by = auth.uid());
  assert exists (select 1 from public.sbuild_work_assignment_events where assignment_id = assignment and new_status = 'assigned');
  begin
    perform public.sbuild_award_open_job(listing,'00000000-0000-4000-8000-000000008952');
    raise exception 'A second assignment was created for the same listing';
  exception when check_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
declare
  task uuid;
begin
  select id into strict task from public.sbuild_work_assignments;
  begin
    update public.sbuild_work_assignments set status = 'in_progress' where id = task;
    raise exception 'Awarded assignment allowed work before acknowledgement';
  exception when check_violation then null; end;
  insert into public.sbuild_work_assignment_acknowledgements(assignment_id) values (task);
  update public.sbuild_work_assignments set status = 'in_progress' where id = task;
  assert exists (select 1 from public.sbuild_work_assignments where id = task and status = 'in_progress');
  begin
    update public.sbuild_work_assignments set assigned_to = '00000000-0000-4000-8000-000000008952';
    raise exception 'Assigned worker transferred the assignment';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
