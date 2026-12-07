begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000010','Director','owner',true),
 ('00000000-0000-4000-8000-000000000011','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000000012','First reviewer','foreman',true),
 ('00000000-0000-4000-8000-000000000013','Worker','worker',true),
 ('00000000-0000-4000-8000-000000000014','Inactive','foreman',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000011'),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000012'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012'),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013'),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000014');
insert into public.sbuild_work_reports (id,project_id,worker_id,status,fixture_gate_open) values
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013','submitted',true),
 ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013','submitted',false),
 ('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000013','submitted',true),
 ('00000000-0000-4000-8000-000000000024','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','submitted',true),
 ('00000000-0000-4000-8000-000000000025','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013','submitted',true),
 ('00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','submitted',true),
 ('00000000-0000-4000-8000-000000000027','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013','submitted',true),
 ('00000000-0000-4000-8000-000000000028','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013','submitted',true);

do $$
begin
  assert not has_function_privilege('anon','public.sbuild_finalize_work_report(uuid)','EXECUTE');
  assert not has_table_privilege('authenticated','public.sbuild_work_report_final_approvals','INSERT,UPDATE,DELETE');
  assert not has_table_privilege('authenticated','public.sbuild_final_approval_delegations','INSERT,UPDATE,DELETE');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
update public.sbuild_work_reports set status = 'foreman_approved',foreman_approved_by = auth.uid()
where id <> '00000000-0000-4000-8000-000000000025';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
update public.sbuild_work_reports set status = 'foreman_approved',foreman_approved_by = auth.uid()
where id = '00000000-0000-4000-8000-000000000025';

do $$
begin
  begin
    perform public.sbuild_grant_final_approval_delegation('00000000-0000-4000-8000-000000000051',
      '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',
      now() - interval '1 hour',now() + interval '1 hour','Unauthorized');
    raise exception 'Non-owner granted approval authority';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.sbuild_work_reports set status = 'owner_approved',owner_approved_by = auth.uid()
    where id = '00000000-0000-4000-8000-000000000021';
    raise exception 'A direct table update bypassed delegation';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.sbuild_work_reports set worker_id = '00000000-0000-4000-8000-000000000013',
      status = 'submitted',foreman_approved_by = null
    where id = '00000000-0000-4000-8000-000000000024';
    raise exception 'An author could conceal self-review by switching worker';
  exception when check_violation then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  grant_id constant uuid := '00000000-0000-4000-8000-000000000051';
  project constant uuid := '00000000-0000-4000-8000-000000000001';
  delegate constant uuid := '00000000-0000-4000-8000-000000000011';
begin
  assert public.sbuild_grant_final_approval_delegation(grant_id,project,delegate,
    now() - interval '1 hour',now() + interval '1 hour','Temporary project coverage') = grant_id;
  assert public.sbuild_grant_final_approval_delegation(grant_id,project,delegate,
    now() - interval '1 hour',now() + interval '1 hour','Temporary project coverage') = grant_id;
  assert (select count(*) from public.sbuild_final_approval_delegations) = 1;
  begin
    perform public.sbuild_grant_final_approval_delegation('00000000-0000-4000-8000-000000000052',project,
      '00000000-0000-4000-8000-000000000014',now(),now() + interval '1 hour','Inactive member');
    raise exception 'Inactive delegate accepted';
  exception when invalid_parameter_value then null;
  end;
  assert not public.sbuild_can_finalize_work_report('00000000-0000-4000-8000-000000000026'), 'director cannot approve own report';
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
declare
  permitted constant uuid := '00000000-0000-4000-8000-000000000021';
begin
  assert public.sbuild_can_finalize_work_report(permitted);
  assert not public.sbuild_can_finalize_work_report('00000000-0000-4000-8000-000000000023'), 'project scope';
  assert not public.sbuild_can_finalize_work_report('00000000-0000-4000-8000-000000000024'), 'assigned author';
  assert not public.sbuild_can_finalize_work_report('00000000-0000-4000-8000-000000000025'), 'first reviewer separation';
  begin
    perform public.sbuild_finalize_work_report('00000000-0000-4000-8000-000000000022');
    raise exception 'Delegation bypassed an existing evidence gate';
  exception when check_violation then null;
  end;
  assert (select count(*) from public.sbuild_work_report_final_approvals) = 0, 'guard rolls audit back';
  assert public.sbuild_finalize_work_report(permitted);
  assert public.sbuild_finalize_work_report(permitted);
  assert (select count(*) from public.sbuild_work_report_final_approvals where report_id = permitted) = 1;
  assert (select delegation_id = '00000000-0000-4000-8000-000000000051' and approved_by = auth.uid()
    from public.sbuild_work_report_final_approvals where report_id = permitted);
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
begin
  assert public.sbuild_revoke_final_approval_delegation('00000000-0000-4000-8000-000000000051','Returned director');
  assert public.sbuild_revoke_final_approval_delegation('00000000-0000-4000-8000-000000000051','Already revoked');
  assert (select count(*) from public.sbuild_final_approval_delegations where revoked_at is not null and revoked_by = auth.uid()) = 1;
end
$$;
update public.sbuild_work_reports set status = 'owner_approved',owner_approved_by = auth.uid()
where id = '00000000-0000-4000-8000-000000000027';

reset role;
insert into public.sbuild_final_approval_delegations (id,project_id,delegate_id,granted_by,starts_at,ends_at,reason)
values
 ('00000000-0000-4000-8000-000000000052','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',
  '00000000-0000-4000-8000-000000000010',now() - interval '2 hours',now() - interval '1 hour','Expired'),
 ('00000000-0000-4000-8000-000000000053','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',
  '00000000-0000-4000-8000-000000000010',now() + interval '1 hour',now() + interval '2 hours','Future');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
begin
  assert not public.sbuild_can_finalize_work_report('00000000-0000-4000-8000-000000000028');
  begin
    perform public.sbuild_finalize_work_report('00000000-0000-4000-8000-000000000028');
    raise exception 'Revoked, expired or future grant was usable';
  exception when insufficient_privilege then null;
  end;
end
$$;
reset role;
do $$
begin
  assert (select count(*) from public.sbuild_work_report_final_approvals) = 2;
  assert exists (select 1 from public.sbuild_work_report_final_approvals where delegation_id is null
    and report_id = '00000000-0000-4000-8000-000000000027');
end
$$;
-- This fixture has no estimate relation. Exercise the approval invariant even
-- for a legacy finalized report that has no row in the new approval audit.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',true);
insert into public.sbuild_work_reports (id,project_id,worker_id,status)
values ('00000000-0000-4000-8000-000000000033',
  '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013','submitted');
-- Reproduce the historical state that predates deployment of this migration.
alter table public.sbuild_work_reports disable trigger enforce_work_report_final_delegation;
update public.sbuild_work_reports set status = 'owner_approved'
where id = '00000000-0000-4000-8000-000000000033';
alter table public.sbuild_work_reports enable trigger enforce_work_report_final_delegation;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  finalized constant uuid := '00000000-0000-4000-8000-000000000033';
  draft constant uuid := '00000000-0000-4000-8000-000000000034';
begin
  assert not exists (select 1 from public.sbuild_work_report_final_approvals where report_id = finalized);
  begin
    update public.sbuild_work_reports set fixture_gate_open = false where id = finalized;
    raise exception 'Director changed a finalized report without an estimate';
  exception when check_violation then
    assert sqlerrm = 'Finalized work reports are immutable';
  end;
  begin
    delete from public.sbuild_work_reports where id = finalized;
    raise exception 'Director deleted a legacy finalized report without an estimate';
  exception when check_violation then
    assert sqlerrm = 'Finalized work reports cannot be deleted';
  end;
  assert (select status from public.sbuild_work_reports where id = finalized) = 'owner_approved';
  insert into public.sbuild_work_reports (id,project_id,worker_id,status)
  values (draft,'00000000-0000-4000-8000-000000000001',auth.uid(),'submitted');
  delete from public.sbuild_work_reports where id = draft;
  assert found, 'The guard must preserve allowed deletion of an unfinalized report';
end
$$;
reset role;

-- An explicit project route affects new reports only.
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
begin
  begin
    perform public.sbuild_set_work_approval_route('00000000-0000-4000-8000-000000000001','direct','Unauthorized');
    raise exception 'Foreman changed the project route';
  exception when insufficient_privilege then null;
  end;
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000001';
  other constant uuid := '00000000-0000-4000-8000-000000000002';
begin
  assert public.sbuild_get_work_approval_route(project) = 'two_stage';
  assert public.sbuild_set_work_approval_route(project,'direct','Director reviews new jobs directly');
  assert public.sbuild_get_work_approval_route(project) = 'direct';
  assert public.sbuild_get_work_approval_route(other) = 'two_stage';
end
$$;
select public.sbuild_grant_final_approval_delegation(
  '00000000-0000-4000-8000-000000000054','00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000011',now() - interval '10 minutes',now() + interval '10 minutes','Direct coverage');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',true);
insert into public.sbuild_work_reports (id,project_id,worker_id,status,fixture_gate_open,approval_route) values
  ('00000000-0000-4000-8000-000000000029','00000000-0000-4000-8000-000000000001',auth.uid(),'submitted',true,'two_stage'),
  ('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000001',auth.uid(),'submitted',false,'two_stage'),
  ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000001',auth.uid(),'submitted',true,'direct');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
select public.sbuild_set_work_approval_route('00000000-0000-4000-8000-000000000001','two_stage','Restore two-stage defaults');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',true);
insert into public.sbuild_work_reports (id,project_id,worker_id,status,approval_route) values
  ('00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000001',auth.uid(),'submitted','direct');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
declare
  direct_report constant uuid := '00000000-0000-4000-8000-000000000029';
  blocked_report constant uuid := '00000000-0000-4000-8000-000000000030';
  staged_report constant uuid := '00000000-0000-4000-8000-000000000032';
begin
  assert (select approval_route from public.sbuild_work_reports where id = direct_report) = 'direct';
  assert (select approval_route from public.sbuild_work_reports where id = staged_report) = 'two_stage';
  assert not public.sbuild_can_finalize_work_report(staged_report);
  begin
    update public.sbuild_work_reports set approval_route = 'direct' where id = staged_report;
    raise exception 'User rewrote an existing approval route';
  exception when check_violation then null;
  end;
  begin
    update public.sbuild_work_reports set status = 'foreman_approved',foreman_approved_by = auth.uid() where id = direct_report;
    raise exception 'Direct report entered first-stage review';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_finalize_work_report(blocked_report);
    raise exception 'Direct route bypassed existing evidence gates';
  exception when check_violation then null;
  end;
  assert not exists (select 1 from public.sbuild_work_report_final_approvals where report_id = blocked_report);
  assert public.sbuild_finalize_work_report(direct_report);
  assert (select approval_route = 'direct' and delegation_id = '00000000-0000-4000-8000-000000000054'
    from public.sbuild_work_report_final_approvals where report_id = direct_report);
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
begin
  assert public.sbuild_finalize_work_report('00000000-0000-4000-8000-000000000031');
  assert not public.sbuild_can_finalize_work_report('00000000-0000-4000-8000-000000000032');
  update public.sbuild_work_reports set status = 'foreman_approved',foreman_approved_by = auth.uid()
    where id = '00000000-0000-4000-8000-000000000032';
  assert not public.sbuild_can_finalize_work_report('00000000-0000-4000-8000-000000000032'), 'same director cannot review both stages';
end
$$;
reset role;
do $$
begin
  assert (select count(*) from sbuild_private.work_approval_route_events) = 2;
  assert (select count(*) from public.sbuild_work_report_final_approvals where approval_route = 'direct') = 2;
end
$$;
rollback;
