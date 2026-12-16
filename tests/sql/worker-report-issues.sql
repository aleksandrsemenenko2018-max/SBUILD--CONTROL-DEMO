begin;
insert into public.sbuild_projects(id,name) values
 ('00000000-0000-4000-8000-000000009351','Issue report A'),('00000000-0000-4000-8000-000000009352','Issue report B');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009353','QA manager','owner',true),
 ('00000000-0000-4000-8000-000000009354','QA worker','worker',true),
 ('00000000-0000-4000-8000-000000009355','QA other','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009351','00000000-0000-4000-8000-000000009354'),
 ('00000000-0000-4000-8000-000000009351','00000000-0000-4000-8000-000000009355');
insert into public.sbuild_issues(id,project_id,status,reported_by,title,category,priority) values
 ('00000000-0000-4000-8000-000000009361','00000000-0000-4000-8000-000000009351','open','00000000-0000-4000-8000-000000009354','Own report issue','problem','normal'),
 ('00000000-0000-4000-8000-000000009362','00000000-0000-4000-8000-000000009351','open','00000000-0000-4000-8000-000000009355','Another report issue','problem','normal'),
 ('00000000-0000-4000-8000-000000009363','00000000-0000-4000-8000-000000009352','open','00000000-0000-4000-8000-000000009354','Foreign project','problem','normal');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009354',true);
do $$ declare
 a constant uuid:='00000000-0000-4000-8000-000000009351';
 b constant uuid:='00000000-0000-4000-8000-000000009352';
 own constant uuid:='00000000-0000-4000-8000-000000009361';
 other constant uuid:='00000000-0000-4000-8000-000000009362';
begin
 assert (select id from public.sbuild_worker_report_issues(a))=own;
 assert not exists(select 1 from public.sbuild_worker_report_issues(b));
 begin
   perform public.sbuild_worker_resolve_report_issue(a,other,'Not assigned');
   raise exception 'Other worker issue writable';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_worker_resolve_report_issue(b,'00000000-0000-4000-8000-000000009363','Foreign');
   raise exception 'Other project writable';
 exception when insufficient_privilege then null; end;
 assert public.sbuild_worker_resolve_report_issue(a,own,'Вирішено')=own;
 assert public.sbuild_worker_resolve_report_issue(a,own,'Вирішено')=own;
 assert not exists(select 1 from public.sbuild_worker_report_issues(a));
 begin
   perform public.sbuild_worker_resolve_report_issue(a,own,'Changed note');
   raise exception 'Resolution reverted';
 exception when check_violation then null; end;
end $$;
reset role;
do $$ begin assert exists(select 1 from public.sbuild_issues
 where id='00000000-0000-4000-8000-000000009361' and status='resolved' and resolution='Вирішено'); end $$;
rollback;
