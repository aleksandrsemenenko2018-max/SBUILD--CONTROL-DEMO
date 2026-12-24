-- Run after work-report-submit-once-fixture.sql, work_report_submit_once.sql and work_report_client_rates.sql.
begin;
insert into public.sbuild_profiles (user_id,full_name,role,active) values
  ('00000000-0000-4000-8000-000000004801','Offline worker','worker',true),
  ('00000000-0000-4000-8000-000000004802','Other worker','worker',true),
  ('00000000-0000-4000-8000-000000004803','Project foreman','foreman',true),
  ('00000000-0000-4000-8000-000000004804','Company owner','owner',true);
insert into public.sbuild_projects (id) values
  ('00000000-0000-4000-8000-000000004811'), ('00000000-0000-4000-8000-000000004812');
insert into public.sbuild_project_members (project_id,user_id) values
  ('00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004801'),
  ('00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004802'),
  ('00000000-0000-4000-8000-000000004811','00000000-0000-4000-8000-000000004803');
insert into public.sbuild_zones (id,project_id,name) values
  ('00000000-0000-4000-8000-000000004821','00000000-0000-4000-8000-000000004811','Offline room'),
  ('00000000-0000-4000-8000-000000004822','00000000-0000-4000-8000-000000004812','Other room');

-- An extra fixture restriction distinguishes the RPC's invoker privileges from a definer bypass.
alter policy fixture_report_insert on public.sbuild_work_reports
  with check (sbuild_private.can_access_project(project_id) and quantity <= 80);
select set_config('report_submit.measures',
  '[{"description":"Work from Thursday","unit":"м²","quantity":72,"worker_rate":10,"client_rate":12},
    {"description":"Work from Friday","unit":"м²","quantity":28,"worker_rate":10,"client_rate":12}]',true);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000004811';
  zone constant uuid := '00000000-0000-4000-8000-000000004821';
  batch constant uuid := '00000000-0000-4000-8000-000000004831';
  second_batch constant uuid := '00000000-0000-4000-8000-000000004832';
  work_day constant date := '2026-01-02';
  measures constant jsonb := current_setting('report_submit.measures')::jsonb;
  report_ids uuid[];
begin
  assert public.sbuild_work_report_submission_version() = 1;
  -- The transaction has accepted both rows. Simulate the caller discarding this first response.
  report_ids := public.sbuild_submit_work_reports_once(project,batch,zone,work_day,measures);
  perform set_config('report_submit.ids',report_ids::text,true);
  assert cardinality(report_ids) = 2 and report_ids[1] <> report_ids[2];
  assert public.sbuild_submit_work_reports_once(project,batch,zone,work_day,
    jsonb_set(measures,'{0,quantity}','72.000')) = report_ids;
  assert (select count(*) from public.sbuild_work_reports where project_id = project) = 2;
  assert (select description from public.sbuild_work_reports where id = report_ids[2]) = 'Work from Friday';
  begin
    perform public.sbuild_submit_work_reports_once(project,batch,zone,work_day+1,measures);
    raise exception 'A retry silently changed the original work date';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_submit_work_reports_once(project,second_batch,zone,work_day,
      jsonb_set(measures,'{1,quantity}','81'));
    raise exception 'The RPC bypassed the existing report insert policy';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.sbuild_work_reports where project_id = project) = 2;
  begin
    perform public.sbuild_submit_work_reports_once(project,second_batch,zone,work_day,
      jsonb_set(measures,'{0,status}','"owner_approved"'));
    raise exception 'The RPC accepted a client-selected approval status';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_submit_work_reports_once(project,second_batch,
      '00000000-0000-4000-8000-000000004822',work_day,measures);
    raise exception 'The RPC accepted a zone from another project';
  exception when insufficient_privilege then null;
  end;
  begin
    perform payload_digest from sbuild_private.work_report_receipts;
    raise exception 'An authenticated worker read private report receipt digests';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- The same operation ID cannot expose another author's receipt.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004802',true);
do $$ begin
  assert sbuild_private.match_work_report_receipt('00000000-0000-4000-8000-000000004811',
    '00000000-0000-4000-8000-000000004831',array[]::bytea[]) is null;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004803',true);
update public.sbuild_work_reports set status = 'foreman_approved', foreman_approved_by = auth.uid()
where id = (current_setting('report_submit.ids')::uuid[])[1];
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004804',true);
select public.sbuild_finalize_work_report((current_setting('report_submit.ids')::uuid[])[1]);

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000004811';
  zone constant uuid := '00000000-0000-4000-8000-000000004821';
  batch constant uuid := '00000000-0000-4000-8000-000000004831';
  work_day constant date := '2026-01-02';
  measures constant jsonb := current_setting('report_submit.measures')::jsonb;
  report_ids constant uuid[] := current_setting('report_submit.ids')::uuid[];
begin
  assert public.sbuild_submit_work_reports_once(project,batch,zone,work_day,measures) = report_ids;
  assert (select status from public.sbuild_work_reports where id = report_ids[1]) = 'owner_approved';
  begin
    perform public.sbuild_submit_work_reports_once(project,batch,zone,work_day,
      jsonb_set(measures,'{0,worker_rate}','11'));
    raise exception 'A retry changed the approved worker rate';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_submit_work_reports_once(project,batch,zone,work_day,
      jsonb_set(measures,'{0,client_rate}','13'));
    raise exception 'A retry changed the approved client rate';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

reset role;
do $$ begin
  assert (select count(*) from sbuild_private.work_report_receipts) = 2;
  assert (select worker_rate = 10 and client_rate = 12 and status = 'owner_approved'
    from public.sbuild_work_reports where id = (current_setting('report_submit.ids')::uuid[])[1]);
end $$;
set local role authenticated;
do $$
declare
  source_ids uuid[] := current_setting('report_submit.ids')::uuid[];
  operation uuid := '00000000-0000-4000-8000-000000004833';
  supplement uuid;
begin
  supplement := public.sbuild_submit_work_report_supplement(source_ids[1],operation,'Omitted work','м²',6);
  assert public.sbuild_submit_work_report_supplement(source_ids[1],operation,'Omitted work','м²',6) = supplement;
  assert (select source_report_id from public.sbuild_work_report_supplements where report_id=supplement) = source_ids[1];
  assert (select status = 'submitted' and quantity=6 and worker_rate is null
    from public.sbuild_work_reports where id = supplement);
  assert (select status = 'owner_approved' and quantity=72 from public.sbuild_work_reports where id=source_ids[1]);
  begin
    perform public.sbuild_submit_work_report_supplement(source_ids[2],operation,'Omitted work','м²',6);
    raise exception 'Supplement operation changed its source';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004802',true);
  assert not exists (select 1 from public.sbuild_work_report_supplements where report_id = supplement);
  begin
    perform public.sbuild_submit_work_report_supplement(source_ids[1],gen_random_uuid(),'Foreign work','м²',6);
    raise exception 'A coworker submitted a supplement against another author';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004801',true);
end $$;
reset role;
delete from public.sbuild_project_members
where user_id = '00000000-0000-4000-8000-000000004801';
set local role authenticated;
do $$ begin
  begin
    perform public.sbuild_submit_work_reports_once('00000000-0000-4000-8000-000000004811',
      '00000000-0000-4000-8000-000000004831','00000000-0000-4000-8000-000000004821',
      '2026-01-02',current_setting('report_submit.measures')::jsonb);
    raise exception 'A revoked worker could retrieve a receipt';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
