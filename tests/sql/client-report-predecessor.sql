\set ON_ERROR_STOP on
begin;
insert into public.sbuild_projects (id,name,status) values
 ('00000000-0000-4000-8000-000000019891','Identity fixture A','active'),
 ('00000000-0000-4000-8000-000000019892','Identity fixture B','active');
insert into public.sbuild_profiles (user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000019893','Synthetic owner','owner',true),
 ('00000000-0000-4000-8000-000000019894','Synthetic worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000019891','00000000-0000-4000-8000-000000019894');
insert into sbuild_private.client_operation_period_headings values
 ('00000000-0000-4000-8000-000000019891','2025-06-09','2025-06-19','Identity fixture A'),
 ('00000000-0000-4000-8000-000000019891','2025-06-16','2025-06-22','Identity fixture A'),
 ('00000000-0000-4000-8000-000000019891','2025-06-20','2025-06-29','Identity fixture A'),
 ('00000000-0000-4000-8000-000000019892','2025-06-09','2025-06-19','Identity fixture B');

do $$
begin
  assert not (select prosecdef from pg_proc where oid =
    'public.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean)'::regprocedure);
  assert not (select prosecdef from pg_proc where oid =
    'public.sbuild_client_report_predecessor(uuid,uuid)'::regprocedure);
  assert not (select prosecdef from pg_proc where oid =
    'public.sbuild_cancel_client_report_identity(uuid,uuid)'::regprocedure);
  assert (select prosecdef from pg_proc where oid =
    'sbuild_private.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean)'::regprocedure);
  assert not has_function_privilege('anon','public.sbuild_client_report_predecessor(uuid,uuid)','EXECUTE');
  assert not has_function_privilege('service_role','public.sbuild_client_report_predecessor(uuid,uuid)','EXECUTE');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000019893',true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000019891';
  b constant uuid := '00000000-0000-4000-8000-000000019892';
  first_op constant uuid := '00000000-0000-4000-8000-000000019900';
  next_op constant uuid := '00000000-0000-4000-8000-000000019901';
  third_op constant uuid := '00000000-0000-4000-8000-000000019902';
  foreign_id uuid;
  prior_id uuid;
  current_id uuid;
begin
  begin
    perform public.sbuild_issue_client_report_identity(a,'2025-06-09','2025-06-19',first_op,null,false);
    raise exception 'Missing choice accepted';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_issue_client_report_identity(a,'2025-06-09','2025-06-18',first_op,null,true);
    raise exception 'Unknown heading accepted';
  exception when check_violation then null; end;
  assert (select status from public.sbuild_client_report_predecessor(a,first_op)) = 'unavailable';
  prior_id := public.sbuild_issue_client_report_identity(a,'2025-06-09','2025-06-19',first_op,null,true);
  foreign_id := public.sbuild_issue_client_report_identity(b,'2025-06-09','2025-06-19',first_op,null,true);
  assert prior_id <> foreign_id;
  assert (select status from public.sbuild_client_report_predecessor(a,prior_id)) = 'confirmed-none';
  assert (select status from public.sbuild_client_report_predecessor(a,foreign_id)) = 'unavailable';
  begin
    perform public.sbuild_issue_client_report_identity(a,'2025-06-16','2025-06-22',next_op,foreign_id,false);
    raise exception 'Cross-project predecessor accepted';
  exception when check_violation then null; end;
  current_id := public.sbuild_issue_client_report_identity(a,'2025-06-16','2025-06-22',next_op,prior_id,false);
  assert (select status from public.sbuild_client_report_predecessor(a,current_id)) = 'confirmed-reference';
  assert (select predecessor_id from public.sbuild_client_report_predecessor(a,current_id)) = prior_id;
  assert public.sbuild_issue_client_report_identity(a,'2025-06-16','2025-06-22',next_op,prior_id,false) = current_id;
  begin
    perform public.sbuild_issue_client_report_identity(a,'2025-06-16','2025-06-22',next_op,null,true);
    raise exception 'Duplicate operation changed immutable choice';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_issue_client_report_identity(a,'2025-06-16','2025-06-22',third_op,null,true);
    raise exception 'Period issued a second time under a new operation';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_cancel_client_report_identity(a,foreign_id);
    raise exception 'Cross-project cancellation accepted';
  exception when check_violation then null; end;
  assert public.sbuild_cancel_client_report_identity(a,prior_id) = prior_id;
  assert public.sbuild_cancel_client_report_identity(a,prior_id) = prior_id;
  assert (select status from public.sbuild_client_report_predecessor(a,prior_id)) = 'unavailable';
  assert (select status from public.sbuild_client_report_predecessor(a,current_id)) = 'unavailable';
  assert (select predecessor_id from public.sbuild_client_report_predecessor(a,current_id)) is null;
  begin
    perform public.sbuild_issue_client_report_identity(a,'2025-06-20','2025-06-29',third_op,prior_id,false);
    raise exception 'Cancelled predecessor accepted';
  exception when check_violation then null; end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000019894',true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000019891';
  op constant uuid := '00000000-0000-4000-8000-000000019902';
begin
  begin
    perform public.sbuild_client_report_predecessor(a,op);
    raise exception 'Worker read owner-only report identity';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_issue_client_report_identity(a,'2025-06-20','2025-06-29',op,null,true);
    raise exception 'Worker issued report';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_cancel_client_report_identity(a,op);
    raise exception 'Worker cancelled report';
  exception when insufficient_privilege then null; end;
end
$$;

reset role;
do $$
begin
  begin
    update sbuild_private.client_report_issues set predecessor_id = null;
    raise exception 'Stored report identity permitted UPDATE';
  exception when check_violation then null; end;
  begin
    delete from sbuild_private.client_report_issue_cancellations;
    raise exception 'Cancellation history permitted DELETE';
  exception when check_violation then null; end;
end
$$;
rollback;
