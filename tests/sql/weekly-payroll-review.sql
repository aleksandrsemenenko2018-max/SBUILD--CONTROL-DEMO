begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007201', true);
do $$
begin
  if has_function_privilege('anon', 'public.sbuild_payroll_review_sheet(uuid,date)', 'EXECUTE')
    or has_function_privilege('authenticated', 'sbuild_private.record_approved_weekly_payout(uuid,uuid,date)', 'EXECUTE')
    or has_table_privilege('authenticated', 'sbuild_private.payroll_reviews', 'UPDATE')
    or has_table_privilege('authenticated', 'sbuild_private.payroll_review_audit', 'SELECT')
    or has_function_privilege('service_role', 'public.sbuild_review_weekly_payroll(uuid,uuid,date,integer,text,text)', 'EXECUTE') then
    raise exception 'Payroll review access grants are too broad';
  end if;
  begin
    perform public.sbuild_record_weekly_payout('00000000-0000-4000-8000-000000007101',
      '00000000-0000-4000-8000-000000007204','2025-06-09');
    raise exception 'Director could record an unreviewed payout';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_set_payroll_project_access('00000000-0000-4000-8000-000000007101',
      '00000000-0000-4000-8000-000000007205', 'accountant');
    raise exception 'Inactive member acquired review access';
  exception when check_violation then null; end;
end
$$;
select public.sbuild_set_payroll_project_access('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007202', 'accountant');
select public.sbuild_set_payroll_project_access('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007203', 'approver');
do $$
begin
  if (select count(*) from public.sbuild_payroll_project_roster('00000000-0000-4000-8000-000000007101')) <> 3
    or not exists (select 1 from public.sbuild_payroll_project_roster('00000000-0000-4000-8000-000000007101')
      where duty = 'accountant' and user_id = '00000000-0000-4000-8000-000000007202') then
    raise exception 'Director roster does not reflect scoped payroll duties';
  end if;
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007204', true);
do $$
begin
  begin
    perform public.sbuild_payroll_review_sheet('00000000-0000-4000-8000-000000007101', '2025-06-09');
    raise exception 'Worker could read the project review sheet';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_payroll_project_roster('00000000-0000-4000-8000-000000007101');
    raise exception 'Worker could read the project roster';
  exception when insufficient_privilege then null; end;
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007202', true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000007101';
  worker constant uuid := '00000000-0000-4000-8000-000000007204';
  sheet jsonb;
begin
  begin
    perform public.sbuild_payroll_review_sheet('00000000-0000-4000-8000-000000007102', '2025-06-09');
    raise exception 'Accountant could read another project review sheet';
  exception when insufficient_privilege then null; end;
  sheet := public.sbuild_payroll_review_sheet(pid, '2025-06-09');
  if sheet->>'duty' is distinct from 'accountant' or (sheet->'items'->0->>'earned_amount')::numeric is distinct from 300 then
    raise exception 'Unexpected accountant sheet %', sheet;
  end if;
  if public.sbuild_review_weekly_payroll(pid, worker, '2025-06-09', 0, 'account_review', 'Checked source reports') <> 1 then
    raise exception 'Accountant review revision mismatch';
  end if;
  begin
    perform public.sbuild_review_weekly_payroll(pid, worker, '2025-06-09', 1, 'approve', 'Wrong duty');
    raise exception 'Accountant could approve the payout';
  exception when insufficient_privilege then null; end;
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007203', true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000007101';
  worker constant uuid := '00000000-0000-4000-8000-000000007204';
begin
  begin
    perform public.sbuild_review_weekly_payroll(pid, worker, '2025-06-09', 0, 'approve', 'Stale revision');
    raise exception 'Stale revision could approve the payout';
  exception when serialization_failure then null; end;
  if public.sbuild_review_weekly_payroll(pid, worker, '2025-06-09', 1, 'return', 'Verify an adjustment') <> 2 then
    raise exception 'Returned review revision mismatch';
  end if;
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007202', true);
select public.sbuild_review_weekly_payroll('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007204','2025-06-09',2,'account_review','Reviewed corrections');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007203', true);
select public.sbuild_review_weekly_payroll('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007204','2025-06-09',3,'approve','Approved based on review');

reset role;
do $$
begin
  if exists (select 1 from public.sbuild_weekly_payouts) then
    raise exception 'Approval posted a paid record';
  end if;
end
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007203', true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000007101';
  worker constant uuid := '00000000-0000-4000-8000-000000007204';
begin
  if public.sbuild_review_weekly_payroll(pid, worker, '2025-06-09', 4, 'return', 'Supporting documents need review') <> 5 then
    raise exception 'Approved but unrecorded payout could not be returned';
  end if;
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007201', true);
do $$
begin
  begin
    perform public.sbuild_record_weekly_payout('00000000-0000-4000-8000-000000007101',
      '00000000-0000-4000-8000-000000007204','2025-06-09');
    raise exception 'Returned approval could still be recorded';
  exception when check_violation then null; end;
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007202', true);
select public.sbuild_review_weekly_payroll('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007204','2025-06-09',5,'account_review','Supporting documents reviewed again');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007203', true);
select public.sbuild_review_weekly_payroll('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007204','2025-06-09',6,'approve','Reapproved unchanged amount');
reset role;
update public.sbuild_work_reports set worker_rate = 80 where id = '00000000-0000-4000-8000-000000007301';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007201', true);
do $$
begin
  begin
    perform public.sbuild_record_weekly_payout('00000000-0000-4000-8000-000000007101',
      '00000000-0000-4000-8000-000000007204','2025-06-09');
    raise exception 'A stale approval recorded a changed amount';
  exception when check_violation then null; end;
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007202', true);
select public.sbuild_review_weekly_payroll('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007204','2025-06-09',7,'account_review','Checked updated amount');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007201', true);
select public.sbuild_review_weekly_payroll('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007204','2025-06-09',8,'approve','Director approval');
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000007101';
  worker constant uuid := '00000000-0000-4000-8000-000000007204';
  first_id uuid;
begin
  first_id := public.sbuild_record_weekly_payout(pid, worker, '2025-06-09');
  if first_id is null or public.sbuild_record_weekly_payout(pid, worker, '2025-06-09') is distinct from first_id then
    raise exception 'Replay of the recorded payout was not idempotent';
  end if;
  begin
    perform public.sbuild_review_weekly_payroll(pid, worker, '2025-06-09', 9, 'return', 'Attempt to reopen paid row');
    raise exception 'Recorded payout could be returned';
  exception when check_violation then null; end;
  perform public.sbuild_set_payroll_project_access(pid,'00000000-0000-4000-8000-000000007203',null);
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000007203', true);
do $$
begin
  begin
    perform public.sbuild_payroll_review_sheet('00000000-0000-4000-8000-000000007101','2025-06-09');
    raise exception 'Revoked delegate could still view the payroll sheet';
  exception when insufficient_privilege then null; end;
end
$$;
reset role;
do $$
begin
  if (select count(*) from public.sbuild_weekly_payouts where amount = 320 and status = 'paid') <> 1
    or (select count(*) from public.sbuild_audit_log where entity_table = 'sbuild_weekly_payouts') <> 1
    or (select count(*) from sbuild_private.payroll_review_audit where entity_table = 'sbuild_payroll_reviews') <> 9
    or (select count(*) from sbuild_private.payroll_review_audit where entity_table = 'sbuild_payroll_project_access') <> 3 then
    raise exception 'Incorrect paid ledger or immutable review history';
  end if;
end
$$;
rollback;
