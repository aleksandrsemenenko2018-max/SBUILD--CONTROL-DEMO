-- Run in the disposable staged workflow clone after its approval, payroll and photo migrations.
begin;
insert into public.sbuild_projects (id,name) values
  ('00000000-0000-4000-8000-000000009851','Technical delegation A'),
  ('00000000-0000-4000-8000-000000009852','Technical delegation B');
insert into public.sbuild_profiles (user_id,full_name,role,active) values
  ('00000000-0000-4000-8000-000000009861','Company owner','owner',true),
  ('00000000-0000-4000-8000-000000009862','Technical director A','technical_director',true),
  ('00000000-0000-4000-8000-000000009863','Technical director B','technical_director',true),
  ('00000000-0000-4000-8000-000000009864','Foreman A','foreman',true),
  ('00000000-0000-4000-8000-000000009865','Shared worker','worker',true),
  ('00000000-0000-4000-8000-000000009866','Accountant A','accountant',true);
insert into public.sbuild_project_members (project_id,user_id)
select project.id, profile.user_id
from public.sbuild_projects project cross join public.sbuild_profiles profile
where project.id in ('00000000-0000-4000-8000-000000009851','00000000-0000-4000-8000-000000009852')
  and profile.user_id in ('00000000-0000-4000-8000-000000009862','00000000-0000-4000-8000-000000009863',
    '00000000-0000-4000-8000-000000009865')
union all values
  ('00000000-0000-4000-8000-000000009851'::uuid,'00000000-0000-4000-8000-000000009864'::uuid),
  ('00000000-0000-4000-8000-000000009851'::uuid,'00000000-0000-4000-8000-000000009866'::uuid);

set local role authenticated;
do $$
declare
  project_a constant uuid := '00000000-0000-4000-8000-000000009851';
  project_b constant uuid := '00000000-0000-4000-8000-000000009852';
  owner_id constant uuid := '00000000-0000-4000-8000-000000009861';
  director_a constant uuid := '00000000-0000-4000-8000-000000009862';
  director_b constant uuid := '00000000-0000-4000-8000-000000009863';
  foreman constant uuid := '00000000-0000-4000-8000-000000009864';
  worker constant uuid := '00000000-0000-4000-8000-000000009865';
  accountant constant uuid := '00000000-0000-4000-8000-000000009866';
  grant_a constant uuid := '00000000-0000-4000-8000-000000009871';
  grant_b constant uuid := '00000000-0000-4000-8000-000000009872';
  report_a constant uuid := '00000000-0000-4000-8000-000000009881';
  report_b constant uuid := '00000000-0000-4000-8000-000000009882';
  pending_a constant uuid := '00000000-0000-4000-8000-000000009883';
  week_start constant date := '2025-06-09';
  report record;
  scope record;
  stage text;
  photo_path text;
begin
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  assert public.sbuild_get_work_approval_route(project_a) = 'two_stage';
  assert public.sbuild_set_work_approval_route(project_b,'direct','Direct technical route');
  assert public.sbuild_grant_final_approval_delegation(grant_a,project_a,director_a,
    now()-interval '1 hour',now()+interval '1 hour','Temporary final review A') = grant_a;
  assert public.sbuild_grant_final_approval_delegation(grant_b,project_b,director_b,
    now()-interval '1 hour',now()+interval '1 hour','Temporary final review B') = grant_b;
  perform public.sbuild_set_payroll_project_access(project_a,accountant,'accountant');

  perform set_config('request.jwt.claim.sub',worker::text,true);
  for report in select * from (values (project_a,report_a),(project_b,report_b),(project_a,pending_a)) as reports(project_id,id)
  loop
    insert into public.sbuild_work_reports
      (id,project_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
    values (report.id,report.project_id,worker,'submitted','2025-06-11','Scoped technical work',4,'м²',100,200);
    -- New reports keep the default before/during/after evidence requirements.
    foreach stage in array array['before','during','after'] loop
      photo_path := report.project_id::text || '/' || report.id::text || '/' || gen_random_uuid()::text || '.jpg';
      insert into storage.objects (bucket_id,name,owner_id,metadata)
      values ('sbuild-work-photos',photo_path,worker::text,'{"mimetype":"image/jpeg","size":1000}');
      perform public.sbuild_register_work_photo(report.id,photo_path,stage,'Synthetic scoped evidence');
    end loop;
  end loop;

  perform set_config('request.jwt.claim.sub',director_a::text,true);
  assert not public.sbuild_can_finalize_work_report(report_a), 'The two-stage route needs an independent first review';
  perform set_config('request.jwt.claim.sub',foreman::text,true);
  update public.sbuild_work_reports set status = 'foreman_approved',foreman_approved_by = auth.uid()
  where id in (report_a,pending_a);

  for scope in select * from (values
    (director_a,project_a,report_a,report_b),(director_b,project_b,report_b,report_a)
  ) as assigned(director, own_project, own_report, other_report)
  loop
    perform set_config('request.jwt.claim.sub',scope.director::text,true);
    assert sbuild_private.can_access_project(project_a) and sbuild_private.can_access_project(project_b);
    assert public.sbuild_can_finalize_work_report(scope.own_report);
    assert not public.sbuild_can_finalize_work_report(scope.other_report);
    begin
      perform public.sbuild_finalize_work_report(scope.other_report);
      raise exception 'Technical director finalized another project without its delegation';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.sbuild_payroll_review_sheet(scope.own_project,week_start);
      raise exception 'Technical final-work delegation revealed the payroll sheet';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.sbuild_review_weekly_payroll(scope.own_project,worker,week_start,0,'approve','Unauthorized finance approval');
      raise exception 'Technical final-work delegation conferred final payout approval';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.sbuild_record_weekly_payout(scope.own_project,worker,week_start);
      raise exception 'Technical final-work delegation could post a payout';
    exception when insufficient_privilege then null;
    end;
  end loop;

  perform set_config('request.jwt.claim.sub',director_a::text,true);
  assert public.sbuild_finalize_work_report(report_a);
  assert public.sbuild_can_finalize_work_report(pending_a);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  assert public.sbuild_revoke_final_approval_delegation(grant_a,'Withdraw project A delegation');
  perform set_config('request.jwt.claim.sub',director_a::text,true);
  assert sbuild_private.can_access_project(project_a), 'Revocation leaves ordinary project membership in place';
  assert not public.sbuild_can_finalize_work_report(pending_a);
  begin
    perform public.sbuild_finalize_work_report(pending_a);
    raise exception 'Former delegate finalized new work using the same identity after revocation';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',director_b::text,true);
  assert public.sbuild_finalize_work_report(report_b), 'Revocation on project A did not affect project B';
  perform set_config('request.jwt.claim.sub',accountant::text,true);
  assert public.sbuild_review_weekly_payroll(project_a,worker,week_start,0,'account_review','Review completed work') = 1;
  begin
    perform public.sbuild_finalize_work_report(pending_a);
    raise exception 'Payroll review duty conferred final approval of technical work';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$ begin
  assert exists (select 1 from public.sbuild_work_report_final_approvals
    where report_id = '00000000-0000-4000-8000-000000009881' and approval_route = 'two_stage'
      and approved_by = '00000000-0000-4000-8000-000000009862' and delegation_id = '00000000-0000-4000-8000-000000009871');
  assert exists (select 1 from public.sbuild_work_report_final_approvals
    where report_id = '00000000-0000-4000-8000-000000009882' and approval_route = 'direct'
      and approved_by = '00000000-0000-4000-8000-000000009863' and delegation_id = '00000000-0000-4000-8000-000000009872');
  assert not exists (select 1 from public.sbuild_work_report_final_approvals
    where report_id = '00000000-0000-4000-8000-000000009883');
  assert (select status from public.sbuild_work_reports
    where id = '00000000-0000-4000-8000-000000009883') = 'foreman_approved';
  assert not exists (select 1 from public.sbuild_weekly_payouts
    where project_id in ('00000000-0000-4000-8000-000000009851','00000000-0000-4000-8000-000000009852'));
end $$;
rollback;
