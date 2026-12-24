-- Disposable run after isolated delegation and report-return tests.
begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000009901'),('00000000-0000-4000-8000-000000009902');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009910','Director','owner',true),
 ('00000000-0000-4000-8000-000000009911','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009912','Worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009911'),
 ('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009912');

insert into public.sbuild_work_reports (id,project_id,worker_id,status,fixture_gate_open)
values
 ('00000000-0000-4000-8000-000000009921','00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009912','submitted',true),
 ('00000000-0000-4000-8000-000000009922','00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009912','submitted',false),
 ('00000000-0000-4000-8000-000000009923','00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009912','submitted',true);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009911',true);
update public.sbuild_work_reports set status = 'foreman_approved',foreman_approved_by = auth.uid()
where id in ('00000000-0000-4000-8000-000000009921','00000000-0000-4000-8000-000000009922');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009910',true);
select public.sbuild_set_work_approval_route('00000000-0000-4000-8000-000000009902','direct','Direct route for other project');
reset role;
select set_config('request.jwt.claim.sub','',true);
insert into public.sbuild_work_reports (id,project_id,worker_id,status)
values ('00000000-0000-4000-8000-000000009924','00000000-0000-4000-8000-000000009902',
 '00000000-0000-4000-8000-000000009912','submitted');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009910',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009901';
  eligible constant uuid := '00000000-0000-4000-8000-000000009921';
  missing_evidence constant uuid := '00000000-0000-4000-8000-000000009922';
  wrong_stage constant uuid := '00000000-0000-4000-8000-000000009923';
  wrong_site constant uuid := '00000000-0000-4000-8000-000000009924';
  results text[];
begin
  begin
    perform public.sbuild_finalize_work_reports(pid,array[eligible,eligible]);
    raise exception 'Batch accepted duplicate work reports';
  exception when invalid_parameter_value then null; end;
  assert (select status from public.sbuild_work_reports where id = eligible) = 'foreman_approved';

  select array_agg(item.outcome order by item.report_id) into results
  from public.sbuild_finalize_work_reports(pid,array[missing_evidence,wrong_site,wrong_stage,eligible]) item;
  assert results = array['approved','blocked','not_eligible','not_eligible'];
  assert (select outcome from public.sbuild_finalize_work_reports(pid,array[eligible])) = 'approved';
  assert (select count(*) from public.sbuild_work_report_final_approvals where report_id in
    (eligible,missing_evidence,wrong_stage,wrong_site)) = 1;
  assert (select status from public.sbuild_work_reports where id = eligible) = 'owner_approved';
  assert (select status from public.sbuild_work_reports where id = missing_evidence) = 'foreman_approved';
  assert (select status from public.sbuild_work_reports where id = wrong_stage) = 'submitted';
  assert (select status from public.sbuild_work_reports where id = wrong_site) = 'submitted';
  assert (select outcome from public.sbuild_finalize_work_reports(
    '00000000-0000-4000-8000-000000009902',array[wrong_site])) = 'approved';
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009912',true);
do $$
begin
  assert (select outcome from public.sbuild_finalize_work_reports('00000000-0000-4000-8000-000000009901',
    array['00000000-0000-4000-8000-000000009922'::uuid])) = 'not_eligible';
  begin
    perform public.sbuild_finalize_work_reports('00000000-0000-4000-8000-000000009902',
      array['00000000-0000-4000-8000-000000009924'::uuid]);
    raise exception 'A worker could open the other project’s approval batch';
  exception when insufficient_privilege then null; end;
end;
$$;
rollback;
