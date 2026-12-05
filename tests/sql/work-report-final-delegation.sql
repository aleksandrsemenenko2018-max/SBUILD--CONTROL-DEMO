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
rollback;
