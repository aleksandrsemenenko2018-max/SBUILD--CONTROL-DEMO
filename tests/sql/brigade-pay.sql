begin;
insert into public.sbuild_projects values ('00000000-0000-4000-8000-000000005001');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000005101', 'Owner', 'owner', true),
 ('00000000-0000-4000-8000-000000005102', 'Brigadier', 'brigadier', true),
 ('00000000-0000-4000-8000-000000005103', 'Worker', 'worker', true),
 ('00000000-0000-4000-8000-000000005104', 'Outsider', 'worker', true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000005001', '00000000-0000-4000-8000-000000005102'),
 ('00000000-0000-4000-8000-000000005001', '00000000-0000-4000-8000-000000005103');
insert into public.sbuild_work_reports (id, project_id, worker_id, status, work_date, quantity, worker_rate) values
 ('00000000-0000-4000-8000-000000005201', '00000000-0000-4000-8000-000000005001', '00000000-0000-4000-8000-000000005102', 'owner_approved', '2025-06-09', 1, 300),
 ('00000000-0000-4000-8000-000000005202', '00000000-0000-4000-8000-000000005001', '00000000-0000-4000-8000-000000005103', 'owner_approved', '2025-06-10', 1, 50);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000005101', true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000005001';
  lead constant uuid := '00000000-0000-4000-8000-000000005102';
begin
  perform set_config('sbuild_test.brigade_id',
    public.sbuild_create_brigade_team(pid, lead, 'Team',
      array['00000000-0000-4000-8000-000000005103'::uuid])::text, true);
  begin
    perform public.sbuild_record_weekly_payout(pid, lead, '2025-06-09');
    raise exception 'Brigade lead payout was allowed before deciding allocation';
  exception when check_violation then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000005102', true);
do $$
declare
  tid constant uuid := current_setting('sbuild_test.brigade_id')::uuid;
  shares constant jsonb := '{"00000000-0000-4000-8000-000000005102":10000,"00000000-0000-4000-8000-000000005103":20000}';
begin
  begin
    perform public.sbuild_save_brigade_pay_split(tid, '2025-06-09', shares, true);
    raise exception 'Brigade lead could approve their proposal';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_save_brigade_pay_split(tid, '2025-06-09',
      '{"00000000-0000-4000-8000-000000005104":30000}', false);
    raise exception 'Outsider split was allowed';
  exception when check_violation then null;
  end;
  begin
    perform public.sbuild_save_brigade_pay_split(tid, '2025-06-09',
      '{"00000000-0000-4000-8000-000000005103":29999}', false);
    raise exception 'A split failed to add to the approved total';
  exception when check_violation then null;
  end;
  perform public.sbuild_save_brigade_pay_split(tid, '2025-06-09', shares, false);
end;
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000005103', true);
do $$
begin
  if jsonb_array_length(public.sbuild_brigade_pay_context('00000000-0000-4000-8000-000000005001', '2025-06-09')) <> 0 then
    raise exception 'Worker read brigade member payouts';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000005101', true);
do $$
declare
  tid constant uuid := current_setting('sbuild_test.brigade_id')::uuid;
  pid constant uuid := '00000000-0000-4000-8000-000000005001';
  worker constant uuid := '00000000-0000-4000-8000-000000005103';
  shares constant jsonb := '{"00000000-0000-4000-8000-000000005102":12500,"00000000-0000-4000-8000-000000005103":17500}';
  payout uuid;
begin
  begin
    perform public.sbuild_record_weekly_payout(pid, worker, '2025-06-09');
    raise exception 'Pending split recipient could be paid';
  exception when check_violation then null;
  end;
  perform public.sbuild_save_brigade_pay_split(tid, '2025-06-09', shares, true);
  if (select sum(earned_amount) from public.sbuild_weekly_payout_summary(pid, '2025-06-09')) <> 350
     or not exists (select 1 from public.sbuild_weekly_payout_summary(pid, '2025-06-09')
       where worker_id = worker and earned_amount = 225) then
    raise exception 'Approved allocation did not conserve total or retain personal pay';
  end if;
  payout := public.sbuild_record_weekly_payout(pid, worker, '2025-06-09');
  if not exists (select 1 from public.sbuild_weekly_payouts where id = payout and amount = 225) then
    raise exception 'Recorded payout did not use the approved allocation';
  end if;
  begin
    perform public.sbuild_save_brigade_pay_split(tid, '2025-06-09', shares, true);
    raise exception 'Approved allocation remained mutable';
  exception when check_violation then null;
  end;
end;
$$;

do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000005001';
  team constant uuid := current_setting('sbuild_test.brigade_id')::uuid;
  first_week jsonb := public.sbuild_brigade_pay_context(project, '2025-06-09')->0;
  second_week jsonb := public.sbuild_brigade_pay_context(project, '2025-06-16')->0;
begin
  assert first_week->>'id' = team::text and second_week->>'id' = team::text;
  assert first_week->'members' = second_week->'members' and jsonb_array_length(second_week->'members') = 2;
  assert first_week->'approved' = 'true'::jsonb and second_week->'approved' = 'false'::jsonb;
  assert second_week->'allocations' = '{}'::jsonb;
end;
$$;
rollback;
