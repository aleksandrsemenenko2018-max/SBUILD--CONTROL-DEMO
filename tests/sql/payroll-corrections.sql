begin;
insert into public.sbuild_weekly_payouts (id,project_id,worker_id,week_start,amount,status,paid_on,recorded_by)
values ('00000000-0000-4000-8000-000000007401','00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007204','2025-06-09',300,'paid','2025-06-16',
  '00000000-0000-4000-8000-000000007201');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007201',true);
select public.sbuild_set_payroll_project_access('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007202','accountant');
select public.sbuild_set_payroll_project_access('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007203','approver');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007202',true);
do $$
declare
  project_id constant uuid := '00000000-0000-4000-8000-000000007101';
  paid_id constant uuid := '00000000-0000-4000-8000-000000007401';
  accepted_id constant uuid := '00000000-0000-4000-8000-000000007501';
begin
  if has_table_privilege('authenticated', 'sbuild_private.payroll_corrections', 'UPDATE')
    or has_function_privilege('anon', 'public.sbuild_payroll_correction_journal(uuid,date)', 'EXECUTE') then
    raise exception 'Private corrections grants are too broad';
  end if;
  if public.sbuild_propose_payroll_correction(project_id,paid_id,accepted_id,-1234,'Input correction') is distinct from accepted_id
    or public.sbuild_propose_payroll_correction(project_id,paid_id,accepted_id,-1234,'Input correction') is distinct from accepted_id then
    raise exception 'Correction creation is not idempotent';
  end if;
  begin
    perform public.sbuild_propose_payroll_correction(project_id,paid_id,accepted_id,1234,'Altered retry');
    raise exception 'An altered retry overwrote the proposal';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_decide_payroll_correction(project_id,accepted_id,1,true,'Self review');
    raise exception 'Accountant was allowed to approve';
  exception when insufficient_privilege then null; end;
  perform public.sbuild_propose_payroll_correction(project_id,paid_id,'00000000-0000-4000-8000-000000007502',-30000,'Excess reduction');
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007203',true);
do $$
declare
  project_id constant uuid := '00000000-0000-4000-8000-000000007101';
  accepted_id constant uuid := '00000000-0000-4000-8000-000000007501';
  rejected_id constant uuid := '00000000-0000-4000-8000-000000007502';
  journal jsonb;
begin
  begin
    perform public.sbuild_decide_payroll_correction('00000000-0000-4000-8000-000000007102',accepted_id,1,true,'Wrong project');
    raise exception 'A delegate could approve across projects';
  exception when insufficient_privilege then null; end;
  if public.sbuild_decide_payroll_correction(project_id,accepted_id,1,true,'Confirmed') <> 2 then
    raise exception 'Correction did not advance to revision 2';
  end if;
  begin
    perform public.sbuild_decide_payroll_correction(project_id,accepted_id,1,false,'Stale rejection');
    raise exception 'An old revision altered the decision';
  exception when serialization_failure then null; end;
  begin
    perform public.sbuild_decide_payroll_correction(project_id,rejected_id,1,true,'Negative balance');
    raise exception 'A negative corrected balance was allowed';
  exception when check_violation then null; end;
  perform public.sbuild_decide_payroll_correction(project_id,rejected_id,1,false,'Rejected');
  journal := public.sbuild_payroll_correction_journal(project_id, '2025-06-09');
  if (journal #>> '{items,0,paid_amount_cents}')::numeric is distinct from 30000
    or (journal #>> '{items,0,adjustment_cents}')::numeric is distinct from -1234
    or (journal #>> '{items,0,net_cents}')::numeric is distinct from 28766
    or jsonb_array_length(journal #> '{items,0,history}') is distinct from 2 then
    raise exception 'Journal balances or history are incorrect';
  end if;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007204',true);
do $$
begin
  begin
    perform public.sbuild_payroll_correction_journal('00000000-0000-4000-8000-000000007101','2025-06-09');
    raise exception 'Worker could read the accounting journal';
  exception when insufficient_privilege then null; end;
end
$$;
reset role;
do $$
begin
  if (select amount from public.sbuild_weekly_payouts where id = '00000000-0000-4000-8000-000000007401')
      is distinct from 300
    or (select count(*) from sbuild_private.payroll_review_audit where entity_table = 'sbuild_payroll_corrections') <> 4 then
    raise exception 'A correction altered the paid row or lost audit history';
  end if;
end
$$;
rollback;
