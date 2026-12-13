-- Reuse payroll-review-fixture.sql and the real project payroll delegation APIs.
begin;
update public.sbuild_profiles set role = 'accountant'
where user_id = '00000000-0000-4000-8000-000000007202';
insert into public.sbuild_profiles (user_id,full_name,role,active) values
  ('00000000-0000-4000-8000-000000007206','Second accountant','accountant',true);

-- Both accountants are members of both projects. Only their financial duties differ.
insert into public.sbuild_project_members (project_id,user_id) values
  ('00000000-0000-4000-8000-000000007101','00000000-0000-4000-8000-000000007206'),
  ('00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007202'),
  ('00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007206'),
  ('00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007204');
insert into public.sbuild_work_reports (id,project_id,worker_id,status,work_date,quantity,worker_rate)
values ('00000000-0000-4000-8000-000000007302','00000000-0000-4000-8000-000000007102',
  '00000000-0000-4000-8000-000000007204','owner_approved','2025-06-12',5,80);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007201',true);
select public.sbuild_set_payroll_project_access('00000000-0000-4000-8000-000000007101',
  '00000000-0000-4000-8000-000000007202','accountant');
select public.sbuild_set_payroll_project_access('00000000-0000-4000-8000-000000007102',
  '00000000-0000-4000-8000-000000007206','accountant');

do $$
declare
  project_a constant uuid := '00000000-0000-4000-8000-000000007101';
  project_b constant uuid := '00000000-0000-4000-8000-000000007102';
  accountant_a constant uuid := '00000000-0000-4000-8000-000000007202';
  accountant_b constant uuid := '00000000-0000-4000-8000-000000007206';
  worker constant uuid := '00000000-0000-4000-8000-000000007204';
  week_start constant date := '2025-06-09';
  scope record;
  sheet jsonb;
begin
  for scope in select * from (values
    (accountant_a,project_a,project_b,300),
    (accountant_b,project_b,project_a,400)
  ) as assigned(accountant, own_project, other_project, earned_amount) loop
    perform set_config('request.jwt.claim.sub',scope.accountant::text,true);

    sheet := public.sbuild_payroll_review_sheet(scope.own_project,week_start);
    assert sheet->>'duty' = 'accountant';
    assert jsonb_array_length(sheet->'items') = 1;
    assert (sheet #>> '{items,0,earned_amount}')::numeric = scope.earned_amount;
    begin
      perform public.sbuild_payroll_review_sheet(scope.other_project,week_start);
      raise exception 'The accountant read a project without a payroll grant';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.sbuild_review_weekly_payroll(scope.other_project,worker,week_start,0,'account_review','Wrong scope');
      raise exception 'The accountant changed a project outside the payroll grant';
    exception when insufficient_privilege then null;
    end;
  end loop;

  perform set_config('request.jwt.claim.sub',accountant_a::text,true);
  assert public.sbuild_review_weekly_payroll(project_a,worker,week_start,0,'account_review','Check A') = 1;
  begin
    perform public.sbuild_review_weekly_payroll(project_a,worker,week_start,1,'approve','Forbidden financial approval');
    raise exception 'The accountant attempted final approval on their own project';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_record_weekly_payout(project_a,worker,week_start);
    raise exception 'The accountant posted a payout on their own project';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007201',true);
  perform public.sbuild_set_payroll_project_access(project_a,accountant_a,null);

  -- The revoked identity presents the same subject on the next API call and is still a project member.
  perform set_config('request.jwt.claim.sub',accountant_a::text,true);
  begin
    perform public.sbuild_payroll_review_sheet(project_a,week_start);
    raise exception 'The revoked accountant read a payroll sheet';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_review_weekly_payroll(project_a,worker,week_start,1,'account_review','Revoked duty');
    raise exception 'The revoked accountant wrote a payroll review';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',accountant_b::text,true);
  assert public.sbuild_review_weekly_payroll(project_b,worker,week_start,0,'account_review','Check B after revoking A') = 1;
  sheet := public.sbuild_payroll_review_sheet(project_b,week_start);
  assert (sheet #>> '{items,0,reviewed_by}')::uuid = accountant_b;
  assert sheet #>> '{items,0,state}' = 'reviewed';
end;
$$;

reset role;
do $$ begin
  assert (select count(*) from sbuild_private.payroll_project_access) = 1;
  assert (select count(*) from sbuild_private.payroll_reviews where state = 'reviewed' and revision = 1) = 2;
  assert (select count(*) from sbuild_private.payroll_review_audit where entity_table = 'sbuild_payroll_project_access') = 3;
  assert not exists (select 1 from public.sbuild_weekly_payouts);
end $$;
rollback;
