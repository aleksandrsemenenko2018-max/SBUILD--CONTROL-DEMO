-- Run after the existing attendance SQL fixture, base migration and attendance_days_off.sql.
begin;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000008901'), ('00000000-0000-4000-8000-000000008902');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000008903','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000008904','Worker','worker',true),
 ('00000000-0000-4000-8000-000000008905','Other worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000008901','00000000-0000-4000-8000-000000008903'),
 ('00000000-0000-4000-8000-000000008901','00000000-0000-4000-8000-000000008904'),
 ('00000000-0000-4000-8000-000000008902','00000000-0000-4000-8000-000000008905');
insert into public.sbuild_work_reports(id,project_id,worker_id,status,work_date,quantity,worker_rate) values
 ('00000000-0000-4000-8000-000000008906','00000000-0000-4000-8000-000000008901',
  '00000000-0000-4000-8000-000000008904','owner_approved','2025-06-09',2.5,100);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008903',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000008901';
  worker constant uuid := '00000000-0000-4000-8000-000000008904';
  weekly record;
begin
  perform public.sbuild_record_daily_attendance(project,worker,'2025-06-09',true,'Legacy present');
  perform public.sbuild_record_daily_attendance(project,worker,'2025-06-10',false,'Legacy absent');
  perform public.sbuild_record_daily_attendance_status(project,worker,'2025-06-11','day_off','Approved day off');
  perform public.sbuild_record_daily_attendance_status(project,worker,'2025-06-11','day_off','Approved day off');
  perform public.sbuild_record_daily_attendance(project,worker,'2025-06-11',false,'Approved day off');

  select count(*) filter (where present) as present_count,
    count(*) filter (where not present and not day_off) as absent_count,
    count(*) filter (where day_off) as days_off
  into weekly from public.sbuild_attendance_daily
  where project_id = project and worker_id = worker and work_date between '2025-06-09' and '2025-06-15';
  assert (weekly.present_count, weekly.absent_count, weekly.days_off) = (1::bigint, 1::bigint, 1::bigint);
  assert exists (select 1 from public.sbuild_attendance_daily where project_id = project
    and worker_id = worker and work_date = '2025-06-11' and not present and day_off);

  perform public.sbuild_record_daily_attendance_status(project,worker,'2025-06-11','absent','Corrected classification');
  assert exists (select 1 from public.sbuild_attendance_daily where project_id = project
    and worker_id = worker and work_date = '2025-06-11' and not present and not day_off);
  perform public.sbuild_record_daily_attendance_status(project,worker,'2025-06-11','day_off','Reconfirmed');
  perform public.sbuild_record_daily_attendance(project,worker,'2025-06-11',true,'Corrected to present');
  assert exists (select 1 from public.sbuild_attendance_daily where project_id = project
    and worker_id = worker and work_date = '2025-06-11' and present and not day_off);
  perform public.sbuild_record_daily_attendance_status(project,worker,'2025-06-11','day_off','Final verified record');

  begin
    perform public.sbuild_record_daily_attendance_status(project,worker,'2025-06-12','vacation','');
    raise exception 'An unsupported classification was accepted';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_record_daily_attendance_status('00000000-0000-4000-8000-000000008902',
      '00000000-0000-4000-8000-000000008905','2025-06-12','day_off','');
    raise exception 'A foreman recorded absence for a foreign project';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008904',true);
do $$ begin
  assert (select count(*) from public.sbuild_attendance_daily where day_off) = 1;
  assert (select earned_amount from public.sbuild_weekly_payout_summary(
    '00000000-0000-4000-8000-000000008901','2025-06-09')) = 250;
  begin
    perform public.sbuild_record_daily_attendance_status('00000000-0000-4000-8000-000000008901',
      '00000000-0000-4000-8000-000000008904','2025-06-12','day_off','');
    raise exception 'A worker recorded their own absence';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008905',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_attendance_daily);
end $$;

reset role;
do $$ begin
  assert (select count(*) from public.sbuild_audit_log
    where entity_table = 'sbuild_attendance_daily' and details ->> 'work_date' = '2025-06-11'
      and details ->> 'status' = 'day_off') = 3;
  assert not exists (select 1 from public.sbuild_weekly_payouts);
end $$;
rollback;
