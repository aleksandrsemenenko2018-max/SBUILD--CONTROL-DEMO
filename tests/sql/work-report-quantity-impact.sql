begin;
insert into public.sbuild_project_members(project_id,user_id) values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912');
insert into sbuild_private.client_operation_cutovers(project_id,start_day,enabled_by) values
 ('00000000-0000-4000-8000-000000000901','2025-12-29','00000000-0000-4000-8000-000000000911');
insert into sbuild_private.client_operations(id,project_id,zone_id,label,quantity,unit,subtotal,closed_by)
values('00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000922',
 'Synthetic publication',1.235,'m²',124,'00000000-0000-4000-8000-000000000911');
insert into sbuild_private.client_operation_components(report_id,operation_id) values
 ('00000000-0000-4000-8000-000000000931','00000000-0000-4000-8000-000000009701');
insert into sbuild_private.client_operation_publications(operation_id,period_start,period_end,published_by) values
 ('00000000-0000-4000-8000-000000009701','2026-01-02','2026-01-03','00000000-0000-4000-8000-000000000911');
insert into public.sbuild_weekly_payouts(project_id,worker_id,week_start,status,amount,paid_on,recorded_by)
 values('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912','2025-12-29',
 'paid',1,'2026-01-05','00000000-0000-4000-8000-000000000911');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
select public.sbuild_propose_work_report_quantity_correction('00000000-0000-4000-8000-000000009702',
 '00000000-0000-4000-8000-000000000931',1.25,'Checked volume');
do $$ begin
 begin
  perform public.sbuild_owner_quantity_correction_impact('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009702');
  raise exception 'Worker read payout or publication context';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_review_work_report_quantity_correction('00000000-0000-4000-8000-000000009702','accepted','Checked');
do $$ declare result jsonb; begin
 result:=public.sbuild_owner_quantity_correction_impact('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009702');
 assert result=jsonb_build_object('report_week','2025-12-29','publication_start','2026-01-02','publication_end','2026-01-03',
   'same_week_snapshot',false,'same_week_payout',true);
 begin
  perform public.sbuild_owner_quantity_correction_impact('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000009702');
  raise exception 'Foreign project context returned';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 assert (select amount from public.sbuild_weekly_payouts where project_id='00000000-0000-4000-8000-000000000901')=1;
 assert (select quantity from public.sbuild_work_reports where id='00000000-0000-4000-8000-000000000931')=1.235;
end $$;
rollback;
