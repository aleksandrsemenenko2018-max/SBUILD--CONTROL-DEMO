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
  '00000000-0000-4000-8000-000000004821','00000000-0000-4000-8000-000000004880','Panel installation','шт',10,'approved');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004804',true);
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000004811';
 e constant uuid := '00000000-0000-4000-8000-000000004870';
begin
 begin
   perform public.sbuild_link_estimate_operation(p,e,'plaster.coat');
   raise exception 'Mismatched operation unit was accepted';
 exception when check_violation then null; end;
 assert public.sbuild_link_estimate_operation(p,e,'electrical.panel-enclosure')=e;
 assert public.sbuild_link_estimate_operation(p,e,'electrical.panel-enclosure')=e;
 begin
   perform public.sbuild_link_estimate_operation(p,e,'electrical.panel-labeling');
   raise exception 'Stable operation was replaced';
 exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000004811';
 z constant uuid := '00000000-0000-4000-8000-000000004821';
 e constant uuid := '00000000-0000-4000-8000-000000004870';
begin
 assert (select operation_key from public.sbuild_list_estimate_operations(p,z))='electrical.panel-enclosure';
 assert not exists(select 1 from public.sbuild_list_estimate_operations('00000000-0000-4000-8000-000000004812',z));
 begin
   perform public.sbuild_link_estimate_operation(p,e,'electrical.panel-enclosure');
   raise exception 'Worker could configure an operation';
 exception when insufficient_privilege then null; end;
 perform public.sbuild_submit_work_reports_once(p,gen_random_uuid(),z,'2026-01-02',
   '[{"description":"Корпус, друге кріплення","unit":"шт","quantity":2,"estimate_item_id":"00000000-0000-4000-8000-000000004870","catalog_id":"00000000-0000-4000-8000-000000004880"}]'::jsonb);
end $$;
reset role;
do $$ begin
 assert exists(select 1 from public.sbuild_work_reports r join sbuild_private.estimate_operation_links l
  on l.estimate_item_id=r.estimate_item_id
  where l.operation_key='electrical.panel-enclosure' and r.quantity=2);
 begin
   update public.sbuild_estimate_items set unit='полюс' where id='00000000-0000-4000-8000-000000004870';
   raise exception 'Stable estimate identity was altered';
 exception when check_violation then null; end;
end $$;
rollback;
