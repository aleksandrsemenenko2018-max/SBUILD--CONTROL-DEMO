-- Use work-assignment + client snapshot fixtures (report shape and owner helper).
begin;
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009851','Second worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009851'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000911');
alter table public.sbuild_work_reports enable row level security;
grant insert on public.sbuild_work_reports to authenticated,service_role;
create policy fixture_report_insert on public.sbuild_work_reports for insert to authenticated
 with check (worker_id=auth.uid() and sbuild_private.can_access_project(project_id));

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000000901';
 worker constant uuid := '00000000-0000-4000-8000-000000000912';
 op constant uuid := '00000000-0000-4000-8000-000000009852';
begin
 assert public.sbuild_set_work_report_creation_block(op,p,worker,true,'Temporary restriction')=op;
 assert public.sbuild_set_work_report_creation_block(op,p,worker,true,'Temporary restriction')=op;
 assert (select count(*) from public.sbuild_work_report_creation_overrides)=1;
 assert (select count(*) from public.sbuild_work_report_creation_candidates(p) where blocked)=1;
 begin
   perform public.sbuild_set_work_report_creation_block(gen_random_uuid(),p,auth.uid(),true,'Owner override');
   raise exception 'Owner override accepted';
 exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ declare p constant uuid := '00000000-0000-4000-8000-000000000901'; begin
 begin
   insert into public.sbuild_work_reports(id,project_id,worker_id,status,work_date,description,quantity,unit,worker_rate)
   values(gen_random_uuid(),p,auth.uid(),'submitted','2026-01-01','Blocked report',1,'m²',10);
   raise exception 'Restricted worker created a report';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_set_work_report_creation_block(gen_random_uuid(),p,auth.uid(),false,'Self restoration');
   raise exception 'Worker restored own permission';
 exception when insufficient_privilege then null; end;
 insert into public.sbuild_work_reports(id,project_id,worker_id,status,work_date,description,quantity,unit,worker_rate)
 values(gen_random_uuid(),'00000000-0000-4000-8000-000000000902',auth.uid(),'submitted','2026-01-01','Other project',1,'m²',10);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009851',true);
insert into public.sbuild_work_reports(id,project_id,worker_id,status,work_date,description,quantity,unit,worker_rate)
values(gen_random_uuid(),'00000000-0000-4000-8000-000000000901',auth.uid(),'submitted','2026-01-01','Second worker',1,'m²',10);

reset role;
set local role service_role;
select set_config('request.jwt.claim.sub','',true);
insert into public.sbuild_work_reports(id,project_id,worker_id,status,work_date,description,quantity,unit,worker_rate)
values(gen_random_uuid(),'00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912',
 'submitted','2026-01-01','Trusted fixture import',1,'m²',10);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_set_work_report_creation_block(gen_random_uuid(),'00000000-0000-4000-8000-000000000901',
 '00000000-0000-4000-8000-000000000912',false,'Restriction lifted');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
insert into public.sbuild_work_reports(id,project_id,worker_id,status,work_date,description,quantity,unit,worker_rate)
values(gen_random_uuid(),'00000000-0000-4000-8000-000000000901',auth.uid(),'submitted','2026-01-01','Restored report',1,'m²',10);
rollback;
