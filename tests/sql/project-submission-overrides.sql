-- Run after work-report-submit-once-fixture.sql, work_report_submit_once.sql and work_report_client_rates.sql.
begin;
insert into public.sbuild_profiles (user_id,full_name,role,active) values
  ('00000000-0000-4000-8000-000000004801','Offline worker','worker',true),
  ('00000000-0000-4000-8000-000000004802','Other worker','worker',true),
  ('00000000-0000-4000-8000-000000004803','Project foreman','foreman',true),
  ('00000000-0000-4000-8000-000000004804','Company owner','owner',true);
insert into public.sbuild_projects (id) values
  ('00000000-0000-4000-8000-000000004811'), ('00000000-0000-4000-8000-000000004812');
insert into public.sbuild_project_members (project_id,user_id) values
  ('00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004801'),
  ('00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004802'),
  ('00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004803');
insert into public.sbuild_zones (id,project_id,name) values
  ('00000000-0000-4000-8000-000000004821','00000000-0000-4000-8000-000000004811','Offline room'),
  ('00000000-0000-4000-8000-000000004822','00000000-0000-4000-8000-000000004812','Other room');

alter table public.sbuild_issues add column if not exists reported_by uuid;
grant insert on public.sbuild_issues to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004804',true);
do $verify$ declare
 p constant uuid := '00000000-0000-4000-8000-000000004811';
 worker constant uuid := '00000000-0000-4000-8000-000000004801';
 op constant uuid := '00000000-0000-4000-8000-000000004891';
begin
 assert public.sbuild_set_project_submission_block(op,p,worker,'material_request',true,'Training')=op;
 assert public.sbuild_set_project_submission_block(op,p,worker,'material_request',true,'Training')=op;
 assert (select blocked from public.sbuild_project_submission_candidates(p,'material_request') where member_id=worker);
 assert not (select blocked from public.sbuild_project_submission_candidates(p,'project_issue') where member_id=worker);
end $verify$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
do $verify$ declare
 p constant uuid := '00000000-0000-4000-8000-000000004811';
 z constant uuid := '00000000-0000-4000-8000-000000004821';
begin
 begin
   insert into public.sbuild_material_requests(id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
   values(gen_random_uuid(),p,z,auth.uid(),'requested','Demo work','Material','kg',2);
   raise exception 'The restricted material request was inserted';
 exception when insufficient_privilege then
   assert sqlerrm like 'Подання цього типу%';
 end;
 insert into public.sbuild_issues(id,project_id,status,reported_by,title,category,priority) values(gen_random_uuid(),p,'open',auth.uid(),'Synthetic problem','problem','normal');
 begin
   perform public.sbuild_set_project_submission_block(gen_random_uuid(),p,auth.uid(),'material_request',false,'Self');
   raise exception 'Worker granted own submission';
 exception when insufficient_privilege then null; end;
end $verify$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004804',true);
select public.sbuild_set_project_submission_block(gen_random_uuid(),'00000000-0000-4000-8000-000000004811',
 '00000000-0000-4000-8000-000000004801','project_issue',true,'Training');
select public.sbuild_set_project_submission_block(gen_random_uuid(),'00000000-0000-4000-8000-000000004811',
 '00000000-0000-4000-8000-000000004801','material_request',false,'Training complete');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
do $verify$ declare
 p constant uuid := '00000000-0000-4000-8000-000000004811';
 z constant uuid := '00000000-0000-4000-8000-000000004821';
begin
 insert into public.sbuild_material_requests(id,project_id,zone_id,requested_by,status,work_type,material_name,unit,quantity)
 values(gen_random_uuid(),p,z,auth.uid(),'requested','Demo work','Material','kg',2);
 begin
   insert into public.sbuild_issues(id,project_id,status,reported_by,title,category,priority) values(gen_random_uuid(),p,'open',auth.uid(),'Synthetic problem','problem','normal');
   raise exception 'The restricted issue was inserted';
 exception when insufficient_privilege then
   assert sqlerrm like 'Подання цього типу%';
 end;
end $verify$;
rollback;
