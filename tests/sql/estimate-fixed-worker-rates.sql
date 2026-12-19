-- Append to the work-estimate suite after the replay-safe submit RPC.
begin;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000009920'),('00000000-0000-4000-8000-000000009921');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009922','Owner','owner',true),
 ('00000000-0000-4000-8000-000000009923','Worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009920','00000000-0000-4000-8000-000000009923');
insert into public.sbuild_estimate_items(id,project_id,description,unit,quantity,status) values
 ('00000000-0000-4000-8000-000000009924','00000000-0000-4000-8000-000000009920','Approved','m²',20,'approved'),
 ('00000000-0000-4000-8000-000000009925','00000000-0000-4000-8000-000000009920','Unverified','m²',20,'fixture');
select set_config('test.fixed_rate.old_payload','[{"description":"Legacy","unit":"m²","quantity":2,"worker_rate":10,"estimate_item_id":"00000000-0000-4000-8000-000000009924"}]',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009923',true);
select set_config('test.fixed_rate.old_ids',public.sbuild_submit_work_reports_once(
 '00000000-0000-4000-8000-000000009920','00000000-0000-4000-8000-000000009926',null,'2026-01-02',
 current_setting('test.fixed_rate.old_payload')::jsonb)::text,true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009922',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000009920';
 item constant uuid := '00000000-0000-4000-8000-000000009924';
 op constant uuid := '00000000-0000-4000-8000-000000009927';
begin
 assert public.sbuild_set_estimate_fixed_worker_rate(op,project,item,25.5,'Approved scope')=op;
 assert public.sbuild_set_estimate_fixed_worker_rate(op,project,item,25.5,'Approved scope')=op;
 begin
  perform public.sbuild_set_estimate_fixed_worker_rate(gen_random_uuid(),project,
   '00000000-0000-4000-8000-000000009925',30,'Unknown state');
  raise exception 'Unverified item received a rule';
 exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009923',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000009920';
 item constant uuid := '00000000-0000-4000-8000-000000009924';
 payload jsonb := current_setting('test.fixed_rate.old_payload')::jsonb;
begin
 assert public.sbuild_get_estimate_fixed_worker_rate(project,item)=25.5;
 assert public.sbuild_get_estimate_fixed_worker_rate('00000000-0000-4000-8000-000000009921',item) is null;
 assert public.sbuild_submit_work_reports_once(project,'00000000-0000-4000-8000-000000009926',null,'2026-01-02',payload)::text
   = current_setting('test.fixed_rate.old_ids');
 begin
  perform public.sbuild_submit_work_reports_once(project,gen_random_uuid(),null,'2026-01-02',payload);
  raise exception 'Mismatched fresh report accepted';
 exception when check_violation then null; end;
 assert cardinality(public.sbuild_submit_work_reports_once(project,gen_random_uuid(),null,'2026-01-02',
   jsonb_set(payload,'{0,worker_rate}','25.5')))=1;
 assert cardinality(public.sbuild_submit_work_reports_once(project,gen_random_uuid(),null,'2026-01-02',
   jsonb_set(payload,'{0,estimate_item_id}','"00000000-0000-4000-8000-000000009925"')))=1;
end $$;
reset role;
do $$ begin
 assert (select worker_rate from public.sbuild_work_reports
 where id=(current_setting('test.fixed_rate.old_ids')::uuid[])[1])=10;
end $$;
rollback;
