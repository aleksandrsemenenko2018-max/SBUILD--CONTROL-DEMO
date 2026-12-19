begin;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000009941'),('00000000-0000-4000-8000-000000009942');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009943','QA Owner','owner',true),
 ('00000000-0000-4000-8000-000000009944','QA Worker 1','worker',true),
 ('00000000-0000-4000-8000-000000009945','QA Worker 2','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009941','00000000-0000-4000-8000-000000009944'),
 ('00000000-0000-4000-8000-000000009941','00000000-0000-4000-8000-000000009945');
insert into public.sbuild_estimate_items(id,project_id,description,unit,quantity,status) values
 ('00000000-0000-4000-8000-000000009946','00000000-0000-4000-8000-000000009941','Same operation','м²',20,'approved');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009944',true);
select set_config('test.individual_rate.first',(public.sbuild_submit_work_reports_once(
 '00000000-0000-4000-8000-000000009941',gen_random_uuid(),null,'2026-01-02',
 '[{"description":"Работа QA","unit":"м²","quantity":1,"estimate_item_id":"00000000-0000-4000-8000-000000009946"}]'))[1]::text,true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009945',true);
select set_config('test.individual_rate.second',(public.sbuild_submit_work_reports_once(
 '00000000-0000-4000-8000-000000009941',gen_random_uuid(),null,'2026-01-02',
 '[{"description":"Работа QA","unit":"м²","quantity":2,"estimate_item_id":"00000000-0000-4000-8000-000000009946"}]'))[1]::text,true);
do $$ begin
 begin
  perform public.sbuild_set_preapproval_worker_report_rate(
   '00000000-0000-4000-8000-000000009941',current_setting('test.individual_rate.second')::uuid,gen_random_uuid(),null,900,'Unauthorized');
  raise exception 'A worker set their own pay';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009943',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000009941';
 item constant uuid := '00000000-0000-4000-8000-000000009946';
 one constant uuid := current_setting('test.individual_rate.first')::uuid;
 two constant uuid := current_setting('test.individual_rate.second')::uuid;
 operation uuid:=gen_random_uuid();
begin
 assert public.sbuild_set_preapproval_worker_report_rate(project,one,operation,null,10.5,'Agreed A')=operation;
 assert public.sbuild_set_preapproval_worker_report_rate(project,one,operation,null,10.5,'Agreed A')=operation;
 perform public.sbuild_set_preapproval_worker_report_rate(project,two,gen_random_uuid(),null,20.25,'Agreed B');
 begin
  perform public.sbuild_set_preapproval_worker_report_rate(project,one,gen_random_uuid(),null,99,'Stale');
  raise exception 'Stale rate was overwritten';
 exception when serialization_failure then null; end;
 perform public.sbuild_set_estimate_fixed_worker_rate(gen_random_uuid(),project,item,25,'Fixed');
 begin
  perform public.sbuild_set_preapproval_worker_report_rate(project,one,gen_random_uuid(),10.5,99,'Against fixed amount');
  raise exception 'Fixed rate was bypassed';
 exception when check_violation then null; end;
end $$;
reset role;
do $$ begin
 assert exists(select 1 from public.sbuild_work_reports where id=current_setting('test.individual_rate.first')::uuid
 and status='submitted' and worker_rate=10.5 and client_rate is null);
 assert exists(select 1 from public.sbuild_work_reports where id=current_setting('test.individual_rate.second')::uuid
 and status='submitted' and worker_rate=20.25 and client_rate is null);
 assert (select count(*) from sbuild_private.work_report_individual_rate_decisions)=2;
end $$;
rollback;
