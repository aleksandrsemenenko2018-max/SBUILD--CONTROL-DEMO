-- Uses work-assignments + client-report-snapshot fixture; no report grants.
begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009801','Client A','client',true),
 ('00000000-0000-4000-8000-000000009802','Client B','client',true),
 ('00000000-0000-4000-8000-000000009803','Foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009801'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009802'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000009802'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009803');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009801',true);
do $$ declare
 request_id constant uuid := '00000000-0000-4000-8000-000000009804';
 project constant uuid := '00000000-0000-4000-8000-000000000901';
begin
 assert (select project_id from public.sbuild_customer_request_projects())=project;
 assert public.sbuild_submit_customer_request(request_id,project,'  Question  ','Check the finish')=request_id;
 assert public.sbuild_submit_customer_request(request_id,project,'Question','Check the finish')=request_id;
 assert (select status from public.sbuild_customer_request_inbox)='received';
 begin
   perform public.sbuild_submit_customer_request(gen_random_uuid(),'00000000-0000-4000-8000-000000000902','Foreign','Forbidden');
   raise exception 'Cross-project request accepted';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_acknowledge_customer_request(request_id);
   raise exception 'Customer acknowledged own request';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009802',true);
do $$ begin
 assert not exists(select 1 from public.sbuild_customer_request_inbox);
end $$;
select public.sbuild_submit_customer_request('00000000-0000-4000-8000-000000009805',
 '00000000-0000-4000-8000-000000000902','Other request','Project B only');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009803',true);
do $$ declare request_id uuid := '00000000-0000-4000-8000-000000009804'; begin
 assert (select count(*) from public.sbuild_customer_request_inbox)=1;
 assert public.sbuild_acknowledge_customer_request(request_id)=request_id;
 assert public.sbuild_acknowledge_customer_request(request_id)=request_id;
 begin
   perform public.sbuild_acknowledge_customer_request('00000000-0000-4000-8000-000000009805');
   raise exception 'Foreman acknowledged foreign request';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009801',true);
do $$ begin
 assert (select status from public.sbuild_customer_request_inbox)='acknowledged';
 assert not has_column_privilege('authenticated','public.sbuild_customer_project_requests','submitted_by','SELECT');
end $$;
reset role;
delete from public.sbuild_project_members where project_id='00000000-0000-4000-8000-000000000901'
  and user_id='00000000-0000-4000-8000-000000009801';
set local role authenticated;
do $$ begin
 assert not exists(select 1 from public.sbuild_customer_request_projects());
 assert not exists(select 1 from public.sbuild_customer_request_inbox);
end $$;
rollback;
