begin;
do $$
begin
  assert not has_column_privilege('anon','public.sbuild_work_reports','client_rate','SELECT');
  assert not has_column_privilege('authenticated','public.sbuild_work_reports','client_rate','SELECT');
  assert has_column_privilege('authenticated','public.sbuild_work_reports','worker_rate','SELECT');
end
$$;

set local role authenticated;
do $$
declare
  actor_no integer;
begin
  for actor_no in 912..915 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000' || actor_no,true);
    begin
      perform client_rate from public.sbuild_work_reports;
      raise exception 'A direct client-rate read was allowed';
    exception when insufficient_privilege then null;
    end;
    begin
      perform 1 from public.sbuild_owner_work_report_rates();
      raise exception 'An inactive director or non-director entered the owner projection';
    exception when insufficient_privilege then null;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
  assert (select count(worker_rate) from public.sbuild_work_reports) = 4, 'scope of existing pay/report reads is preserved';
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  main constant uuid := '00000000-0000-4000-8000-000000000901';
begin
  assert (select count(*) from public.sbuild_owner_work_report_rates(main,'2025-12-29','2026-01-04')) = 2;
  assert (select client_rate = 1 from public.sbuild_owner_work_report_rates(p_project_id=>main,
    p_report_ids=>array['00000000-0000-4000-8000-000000000931'::uuid]));
  assert (select count(*) from public.sbuild_owner_work_report_rates(p_project_id=>main,p_final_only=>false)) = 4;
  assert (select count(*) from public.sbuild_owner_work_report_rates(
    p_project_id=>main,p_after_id=>'00000000-0000-4000-8000-000000000932')) = 1;
end
$$;

reset role;
set local role service_role;
do $$
begin
  assert public.sbuild_capture_client_report_week('2025-12-29','00000000-0000-4000-8000-000000000901') = 1,
    'scheduler definer retains the authorized snapshot calculation';
end
$$;
rollback;
