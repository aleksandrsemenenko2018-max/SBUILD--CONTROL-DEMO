\set ON_ERROR_STOP on
begin;
insert into public.sbuild_projects (id,name,status) values
 ('00000000-0000-4000-8000-000000029891','Synthetic read A','active'),
 ('00000000-0000-4000-8000-000000029892','Synthetic read B','active');
insert into public.sbuild_profiles (user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000029893','Synthetic owner','owner',true),
 ('00000000-0000-4000-8000-000000029894','Synthetic worker','worker',true);
insert into sbuild_private.client_operation_period_headings values
 ('00000000-0000-4000-8000-000000029891','2025-07-01','2025-07-09','Synthetic read A'),
 ('00000000-0000-4000-8000-000000029891','2025-07-07','2025-07-15','Synthetic read A'),
 ('00000000-0000-4000-8000-000000029891','2025-07-12','2025-07-20','Synthetic read A'),
 ('00000000-0000-4000-8000-000000029891','2025-07-20','2025-07-26','Synthetic read A'),
 ('00000000-0000-4000-8000-000000029892','2025-07-01','2025-07-09','Synthetic read B');

-- Simulate a later revision-capable schema only inside this rolled-back test.
alter table sbuild_private.client_report_issues drop constraint client_report_issues_project_id_period_start_period_end_key;
insert into sbuild_private.client_report_issues (id,project_id,period_start,period_end,operation_id,issued_by) values
 ('00000000-0000-4000-8000-000000029901','00000000-0000-4000-8000-000000029891','2025-07-01','2025-07-09',gen_random_uuid(),'00000000-0000-4000-8000-000000029893'),
 ('00000000-0000-4000-8000-000000029902','00000000-0000-4000-8000-000000029891','2025-07-01','2025-07-09',gen_random_uuid(),'00000000-0000-4000-8000-000000029893'),
 ('00000000-0000-4000-8000-000000029903','00000000-0000-4000-8000-000000029891','2025-07-07','2025-07-15',gen_random_uuid(),'00000000-0000-4000-8000-000000029893'),
 ('00000000-0000-4000-8000-000000029904','00000000-0000-4000-8000-000000029891','2025-07-12','2025-07-20',gen_random_uuid(),'00000000-0000-4000-8000-000000029893'),
 ('00000000-0000-4000-8000-000000029905','00000000-0000-4000-8000-000000029892','2025-07-01','2025-07-09',gen_random_uuid(),'00000000-0000-4000-8000-000000029893');
insert into sbuild_private.client_report_issue_cancellations values
 ('00000000-0000-4000-8000-000000029891','00000000-0000-4000-8000-000000029903','00000000-0000-4000-8000-000000029893',now());
do $$ begin
 assert not has_function_privilege('anon','public.sbuild_client_report_identity_context(uuid,date,date)','EXECUTE');
 assert not has_function_privilege('service_role','public.sbuild_client_report_identity_context(uuid,date,date)','EXECUTE');
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000029893',true);
do $$
declare v jsonb;
  a constant uuid := '00000000-0000-4000-8000-000000029891';
begin
  v := public.sbuild_client_report_identity_context(a,'2025-07-20','2025-07-26');
  assert v->>'status' = 'not-issued';
  assert jsonb_array_length(v->'candidates') = 1;
  assert v#>>'{candidates,0,reportId}' = '00000000-0000-4000-8000-000000029904';
  assert v#>>'{candidates,0,start}' = '2025-07-12';
  v := public.sbuild_client_report_identity_context(a,'2025-07-01','2025-07-09');
  assert v->>'status' = 'unavailable' and not (v ? 'reportId' or v ? 'candidates');
  v := public.sbuild_client_report_identity_context(a,'2025-07-07','2025-07-15');
  assert v->>'status' = 'cancelled' and not (v ? 'reportId');
  v := public.sbuild_client_report_identity_context(a,'2025-07-12','2025-07-20');
  assert v->>'status' = 'issued' and v->>'reportId' = '00000000-0000-4000-8000-000000029904';
  assert v#>>'{predecessor,status}' = 'confirmed-none';
  v := public.sbuild_client_report_identity_context(a,'2025-07-12','2025-07-21');
  assert v->>'status' = 'unavailable';
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000029894',true);
do $$ begin
  perform public.sbuild_client_report_identity_context('00000000-0000-4000-8000-000000029891','2025-07-01','2025-07-09');
  raise exception 'Worker read owner context';
exception when insufficient_privilege then null;
end $$;
rollback;
