do $$
begin
  assert (select count(*) from sbuild_private.estimate_fixture_attempts where outcome = 'accepted') = 1;
  assert (select count(*) from sbuild_private.estimate_fixture_attempts where outcome = 'rejected') = 7;
  assert (select sum(quantity) from public.sbuild_work_reports where status = 'owner_approved'
    and estimate_item_id = '00000000-0000-4000-8000-000000008101') = 100;
  assert (select count(*) from public.sbuild_work_report_final_approvals) = 2;
  begin
    update public.sbuild_estimate_items set quantity = 99 where id = '00000000-0000-4000-8000-000000008101';
    raise exception 'Plan quantity reduced below approved work';
  exception when check_violation then null; end;
  begin
    delete from public.sbuild_work_reports where id = '00000000-0000-4000-8000-000000008201';
    raise exception 'An approved linked report was removed';
  exception when check_violation then null; end;
end
$$;

-- One wall and estimate line contribute separately to each installer's weekly pay.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008010',true);
do $$
declare
  project_id constant uuid := '00000000-0000-4000-8000-000000008001';
  first_installer constant uuid := '00000000-0000-4000-8000-000000008011';
  second_installer constant uuid := '00000000-0000-4000-8000-000000008012';
begin
  assert (select count(*) from public.sbuild_weekly_payout_summary(project_id,'2025-06-09')) = 2;
  assert exists (select 1 from public.sbuild_weekly_payout_summary(project_id,'2025-06-09')
    where worker_id = first_installer and report_count = 1 and earned_amount = 6716);
  assert exists (select 1 from public.sbuild_weekly_payout_summary(project_id,'2025-06-09')
    where worker_id = second_installer and report_count = 1 and earned_amount = 968);
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008012',true);
do $$
begin
  assert (select count(*) from public.sbuild_weekly_payout_summary('00000000-0000-4000-8000-000000008001','2025-06-09')) = 1;
  assert exists (select 1 from public.sbuild_weekly_payout_summary('00000000-0000-4000-8000-000000008001','2025-06-09')
    where worker_id = auth.uid() and earned_amount = 968);
end
$$;

-- Keep the same claimed identity but remove the server-side project membership.
reset role;
delete from public.sbuild_project_members where project_id = '00000000-0000-4000-8000-000000008001'
  and user_id = '00000000-0000-4000-8000-000000008012';
set local role authenticated;
do $$
begin
  assert auth.uid() = '00000000-0000-4000-8000-000000008012'::uuid;
  assert not exists (select 1 from public.sbuild_work_reports where project_id = '00000000-0000-4000-8000-000000008001');
  assert not exists (select 1 from public.sbuild_list_report_estimate_items(
    '00000000-0000-4000-8000-000000008001','00000000-0000-4000-8000-000000008031'));
  begin
    perform public.sbuild_weekly_payout_summary('00000000-0000-4000-8000-000000008001','2025-06-09');
    raise exception 'Revoked project membership still allowed payroll access with the same JWT identity';
  exception when insufficient_privilege then null;
  end;
end
$$;
-- The same worker still submits factual work on the other project.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008010',true);
select public.sbuild_set_work_approval_route('00000000-0000-4000-8000-000000008002','direct','Factual work');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008012',true);
insert into public.sbuild_work_reports
  (id,project_id,worker_id,status,unit,quantity,work_date,worker_rate)
values ('00000000-0000-4000-8000-000000008290','00000000-0000-4000-8000-000000008002',
  auth.uid(),'submitted','м²',125,'2025-06-09',10);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008010',true);
do $$
begin
  assert public.sbuild_finalize_work_report('00000000-0000-4000-8000-000000008290');
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008012',true);
do $$
begin
  assert exists (select 1 from public.sbuild_work_reports
    where id = '00000000-0000-4000-8000-000000008290'
      and quantity = 125 and estimate_item_id is null and status = 'owner_approved');
  assert exists (select 1 from public.sbuild_weekly_payout_summary(
    '00000000-0000-4000-8000-000000008002','2025-06-09')
    where worker_id = auth.uid() and earned_amount = 1250);
end
$$;
rollback;
