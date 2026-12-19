-- Base quality, photo evidence and defect fixture before payroll adds report columns.
begin;
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000009971'),('00000000-0000-4000-8000-000000009972');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009973','Author','worker',true),
 ('00000000-0000-4000-8000-000000009974','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009975','Coworker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009973'),
 ('00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009974'),
 ('00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009975');
insert into public.sbuild_zones(id,project_id,name) values
 ('00000000-0000-4000-8000-000000009976','00000000-0000-4000-8000-000000009971','Fixture');
insert into public.sbuild_work_reports(id,project_id,zone_id,worker_id,status) values
 ('00000000-0000-4000-8000-000000009977','00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009976',
 '00000000-0000-4000-8000-000000009973','submitted');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009973',true);
do $$ declare facts record; begin
 select * into strict facts from public.sbuild_report_evidence_preflight(
  '00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009977');
 assert (facts.has_linked_checklist,facts.linked_checklists_approved,facts.has_registered_work_photo,facts.has_unresolved_linked_defect)
 = (false,false,false,false);
end $$;
insert into public.sbuild_quality_checklists(id,project_id,zone_id,report_id,items,status,created_by) values
 ('00000000-0000-4000-8000-000000009978','00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009976',
 '00000000-0000-4000-8000-000000009977','[{"text":"Checked","done":true}]','submitted',auth.uid());
reset role;
insert into public.sbuild_work_photos(project_id,report_id,stage,storage_path) values
 ('00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009977','before',
 '00000000-0000-4000-8000-000000009971/00000000-0000-4000-8000-000000009977/00000000-0000-4000-8000-000000009980.jpg');
insert into public.sbuild_quality_defects(id,project_id,zone_id,report_id,opened_by,title,description) values
 ('00000000-0000-4000-8000-000000009979','00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009976',
 '00000000-0000-4000-8000-000000009977','00000000-0000-4000-8000-000000009974','Private','Private details');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009974',true);
update public.sbuild_quality_checklists set status='approved' where id='00000000-0000-4000-8000-000000009978';
do $$ declare facts record; begin
 select * into strict facts from public.sbuild_report_evidence_preflight(
  '00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009977');
 assert (facts.has_linked_checklist,facts.linked_checklists_approved,facts.has_registered_work_photo,facts.has_unresolved_linked_defect)
 = (true,true,true,true);
 assert (select count(*) from jsonb_object_keys(to_jsonb(facts)))=4;
 begin
  perform public.sbuild_report_evidence_preflight('00000000-0000-4000-8000-000000009972','00000000-0000-4000-8000-000000009977');
  raise exception 'Foreign project could inspect evidence';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009975',true);
do $$ begin
 begin
  perform public.sbuild_report_evidence_preflight('00000000-0000-4000-8000-000000009971','00000000-0000-4000-8000-000000009977');
  raise exception 'Coworker accessed report facts';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
