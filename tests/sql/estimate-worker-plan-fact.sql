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

insert into public.sbuild_estimate_items(id,project_id,zone_id,description,unit,quantity,status) values
 ('00000000-0000-4000-8000-000000004870','00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004821','Complete','m²',10,'approved'),
 ('00000000-0000-4000-8000-000000004871','00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004821','Incomplete','m²',10,'approved');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
select set_config('test.planfact.ids',public.sbuild_submit_work_reports_once(
 '00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004872',
 '00000000-0000-4000-8000-000000004821','2026-01-02',
 '[{"description":"Complete","unit":"m²","quantity":2.5,"worker_rate":10.25,"estimate_item_id":"00000000-0000-4000-8000-000000004870"},
   {"description":"Incomplete","unit":"m²","quantity":3,"estimate_item_id":"00000000-0000-4000-8000-000000004871"},
   {"description":"Pending","unit":"m²","quantity":1,"worker_rate":500,"estimate_item_id":"00000000-0000-4000-8000-000000004870"},
   {"description":"Subcent first","unit":"m²","quantity":0.1,"worker_rate":10.05,"estimate_item_id":"00000000-0000-4000-8000-000000004870"},
   {"description":"Subcent second","unit":"m²","quantity":0.1,"worker_rate":10.05,"estimate_item_id":"00000000-0000-4000-8000-000000004870"}]'::jsonb)::text,true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004803',true);
update public.sbuild_work_reports set status='foreman_approved',foreman_approved_by=auth.uid()
 where id in ((current_setting('test.planfact.ids')::uuid[])[1],(current_setting('test.planfact.ids')::uuid[])[2],
    (current_setting('test.planfact.ids')::uuid[])[4],(current_setting('test.planfact.ids')::uuid[])[5]);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004804',true);
select public.sbuild_finalize_work_report((current_setting('test.planfact.ids')::uuid[])[1]);
select public.sbuild_finalize_work_report((current_setting('test.planfact.ids')::uuid[])[2]);
select public.sbuild_finalize_work_report((current_setting('test.planfact.ids')::uuid[])[4]);
select public.sbuild_finalize_work_report((current_setting('test.planfact.ids')::uuid[])[5]);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000004811';
 first_item constant uuid := '00000000-0000-4000-8000-000000004870';
 second_item constant uuid := '00000000-0000-4000-8000-000000004871';
 row_data record;
begin
 perform public.sbuild_set_estimate_fixed_worker_rate(gen_random_uuid(),project,first_item,12,'Agreed rate');
 perform public.sbuild_set_estimate_fixed_worker_rate(gen_random_uuid(),project,second_item,12,'Agreed rate');
 select * into strict row_data from public.sbuild_owner_estimate_worker_plan_fact(project,null,1);
 assert row_data.estimate_item_id=first_item and row_data.currency='UAH'
  and row_data.planned_worker_cents='12000' and row_data.actual_worker_cents='2765'
  and row_data.actual_quantity=2.7 and row_data.approved_report_count=3 and not row_data.actual_incomplete;
 select * into strict row_data from public.sbuild_owner_estimate_worker_plan_fact(project,first_item,1);
 assert row_data.estimate_item_id=second_item and row_data.actual_quantity=3
   and row_data.actual_worker_cents is null and row_data.actual_incomplete;
 assert not exists(select 1 from public.sbuild_owner_estimate_worker_plan_fact(project,second_item,1));
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
do $$ begin
 begin
  perform public.sbuild_owner_estimate_worker_plan_fact('00000000-0000-4000-8000-000000004811');
  raise exception 'Worker read project totals';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
