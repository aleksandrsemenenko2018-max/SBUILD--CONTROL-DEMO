begin;
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000009830');
insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000009831','Owner A','owner',true),
 ('00000000-0000-4000-8000-000000009832','Owner B','owner',true),
 ('00000000-0000-4000-8000-000000009833','Worker A','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009830','00000000-0000-4000-8000-000000009833');
set local role authenticated;
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000009830';
  lines constant jsonb := '[{"direction":"outflow","date":"2026-12-20","amountCents":12345}]';
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009831',true);
  assert public.sbuild_get_cash_projection_draft(project) is null;
  assert public.sbuild_save_cash_projection_draft(project,0,100000,lines)=1;
  assert public.sbuild_save_cash_projection_draft(project,0,100000,lines)=1;
  assert public.sbuild_get_cash_projection_draft(project)=jsonb_build_object(
    'revision',1,'opening_cents',100000,'movements',lines);
  begin
    perform public.sbuild_save_cash_projection_draft(project,0,200000,lines);
    raise exception 'A stale write overwrote the forecast';
  exception when serialization_failure then null; end;
  begin
    perform public.sbuild_save_cash_projection_draft(project,1,100000,
      '[{"direction":"outflow","date":"2026-02-31","amountCents":12345}]');
    raise exception 'An impossible date was accepted';
  exception when check_violation then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009832',true);
  assert public.sbuild_get_cash_projection_draft(project) is null;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009833',true);
  begin
    perform public.sbuild_get_cash_projection_draft(project);
    raise exception 'A worker read a forecast';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_save_cash_projection_draft(project,0,100000,lines);
    raise exception 'A worker saved a forecast';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
do $$ begin
  assert not exists(select 1 from public.sbuild_project_finance_ledger
    where project_id='00000000-0000-4000-8000-000000009830');
end;
$$;
rollback;
