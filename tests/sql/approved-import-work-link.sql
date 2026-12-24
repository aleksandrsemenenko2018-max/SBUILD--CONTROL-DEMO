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

insert into public.sbuild_estimate_items(id,project_id,zone_id,catalog_id,description,unit,quantity,status) values
 ('00000000-0000-4000-8000-000000004870','00000000-0000-4000-8000-000000004811',
  '00000000-0000-4000-8000-000000004821','00000000-0000-4000-8000-000000004880','Wall','м²',20,'approved'),
 ('00000000-0000-4000-8000-000000004871','00000000-0000-4000-8000-000000004812',
  '00000000-0000-4000-8000-000000004822','00000000-0000-4000-8000-000000004881','Foreign wall','м²',20,'approved');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004804',true);
do $verify$ declare
 p constant uuid := '00000000-0000-4000-8000-000000004811';
 doc constant uuid := '00000000-0000-4000-8000-000000004890';
 map_ok constant jsonb := '{"1":"00000000-0000-4000-8000-000000004870"}';
 map_other constant jsonb := '{"1":"00000000-0000-4000-8000-000000004871"}';
begin
 perform public.sbuild_save_estimate_import(p,doc,gen_random_uuid(),0,'Scope fixture',
   '[{"label":"Wall","unit":"м²","quantity":20,"kind":"work"}]'::jsonb);
 begin
   perform public.sbuild_link_approved_import_work(p,doc,1,map_ok);
   raise exception 'Unapproved saved estimate linked';
 exception when check_violation then null; end;
 perform public.sbuild_approve_estimate_import_version(gen_random_uuid(),p,doc,1);
 assert public.sbuild_review_approved_import_work_link(p,doc,1)#>>'{rows,0,candidates,0,id}'=map_ok->>'1';
 assert jsonb_array_length(public.sbuild_review_approved_import_work_link(p,doc,1)#>'{rows,0,candidates}')=1;
 begin
   perform public.sbuild_link_approved_import_work(p,doc,1,map_other);
   raise exception 'Foreign estimate line linked';
 exception when check_violation then null; end;
 assert public.sbuild_link_approved_import_work(p,doc,1,map_ok)=public.sbuild_link_approved_import_work(p,doc,1,map_ok);
end $verify$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
select public.sbuild_submit_work_reports_once('00000000-0000-4000-8000-000000004811',
 gen_random_uuid(),'00000000-0000-4000-8000-000000004821','2026-01-02',
 '[{"description":"Факт за стіною","unit":"м²","quantity":2,"estimate_item_id":"00000000-0000-4000-8000-000000004870","catalog_id":"00000000-0000-4000-8000-000000004880"}]'::jsonb);
reset role;
do $verify$ begin
 assert (select count(*) from sbuild_private.estimate_version_report_rows where import_id='00000000-0000-4000-8000-000000004890' and row_number=1 and version=1)=1;
 assert (select count(*) from public.sbuild_estimate_items)=2;
end $verify$;
rollback;
