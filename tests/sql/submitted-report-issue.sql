begin;
insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000004871','QA worker','worker',true),
 ('00000000-0000-4000-8000-000000004872','QA other worker','worker',true);
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000004873'),('00000000-0000-4000-8000-000000004874');
insert into public.sbuild_project_members(project_id,user_id) values
 ('00000000-0000-4000-8000-000000004873','00000000-0000-4000-8000-000000004871'),
 ('00000000-0000-4000-8000-000000004873','00000000-0000-4000-8000-000000004872');
insert into public.sbuild_zones(id,project_id,name) values
 ('00000000-0000-4000-8000-000000004875','00000000-0000-4000-8000-000000004873','QA zone');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004871',true);
do $$ declare
 p constant uuid:='00000000-0000-4000-8000-000000004873';
 z constant uuid:='00000000-0000-4000-8000-000000004875';
 op constant uuid:='00000000-0000-4000-8000-000000004876';
 rejected constant uuid:='00000000-0000-4000-8000-000000004877';
 work constant jsonb:='[{"description":"Робота QA","unit":"м²","quantity":3}]';
 problem constant jsonb:='{"title":"Дефект кута","description":"Потрібен огляд"}';
 ids uuid[];
begin
 begin
   perform public.sbuild_register_submitted_report_issue(p,op,problem);
   raise exception 'Issue published before report submission';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_submit_work_report_with_issue(p,rejected,z,'2026-01-02',work,'{"title":"x","description":""}');
   raise exception 'Invalid issue committed';
 exception when invalid_parameter_value then null; end;
 ids:=public.sbuild_submit_work_report_with_issue(p,op,z,'2026-01-02',work,problem);
 assert cardinality(ids)=1;
 assert public.sbuild_submit_work_report_with_issue(p,op,z,'2026-01-02',work,problem)=ids;
 begin
   perform public.sbuild_submit_work_report_with_issue(p,op,z,'2026-01-02',work,'{"title":"Замінено проблему","description":""}');
   raise exception 'A changed issue was accepted on retry';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004872',true);
do $$ begin
 begin
   perform public.sbuild_register_submitted_report_issue('00000000-0000-4000-8000-000000004873',
     '00000000-0000-4000-8000-000000004876','{"title":"Чужий звіт","description":""}');
   raise exception 'Other project worker attached a problem to somebody else’s receipt';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 assert (select count(*) from public.sbuild_work_reports where project_id='00000000-0000-4000-8000-000000004873')=1;
 assert (select count(*) from public.sbuild_issues where project_id='00000000-0000-4000-8000-000000004873'
   and title='Дефект кута' and status='open')=1;
 assert (select count(*) from sbuild_private.submitted_report_issues)=1;
end $$;
rollback;
