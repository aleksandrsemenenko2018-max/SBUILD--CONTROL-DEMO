-- After work-assignments-fixture.sql, work_assignments.sql and quality_defects.sql.
begin;
alter table public.sbuild_work_reports enable row level security;
grant select, update (status,zone_id) on public.sbuild_work_reports to authenticated;
create policy fixture_report_read on public.sbuild_work_reports for select to authenticated
  using (sbuild_private.can_access_project(project_id));
create policy fixture_report_review on public.sbuild_work_reports for update to authenticated
  using (sbuild_private.can_manage_project(project_id))
  with check (sbuild_private.can_manage_project(project_id));

insert into public.sbuild_projects (id) values
  ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.sbuild_profiles (user_id,full_name,role,active) values
  ('00000000-0000-4000-8000-000000000010','Owner','owner',true),
  ('00000000-0000-4000-8000-000000000011','Worker','worker',true),
  ('00000000-0000-4000-8000-000000000012','Foreman','foreman',true),
  ('00000000-0000-4000-8000-000000000013','Other project','worker',true),
  ('00000000-0000-4000-8000-000000000014','Other worker','worker',true),
  ('00000000-0000-4000-8000-000000000015','Inactive worker','worker',false);
insert into public.sbuild_project_members (project_id,user_id) values
  ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011'),
  ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000012'),
  ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000013'),
  ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000014'),
  ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000015');
insert into public.sbuild_zones (id,project_id,name) values
  ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','First'),
  ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','Second'),
  ('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000002','Foreign');
insert into public.sbuild_work_reports (id,project_id,zone_id,worker_id,status) values
  ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000011','foreman_approved');

do $$
begin
  assert not has_table_privilege('authenticated','public.sbuild_quality_defects','INSERT,UPDATE,DELETE');
  assert not has_table_privilege('authenticated','public.sbuild_quality_defect_events','INSERT,UPDATE,DELETE');
  assert not has_function_privilege('anon','public.sbuild_open_quality_defect(uuid,uuid,uuid,text,text,uuid)','EXECUTE');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
declare
  defect constant uuid := '00000000-0000-4000-8000-000000000040';
  project constant uuid := '00000000-0000-4000-8000-000000000001';
  zone constant uuid := '00000000-0000-4000-8000-000000000021';
  report constant uuid := '00000000-0000-4000-8000-000000000031';
begin
  assert public.sbuild_open_quality_defect(defect,project,zone,'Crack','Visible separation',report) = defect;
  assert public.sbuild_open_quality_defect(defect,project,zone,'Crack','Visible separation',report) = defect;
  assert (select count(*) from public.sbuild_quality_defect_events where defect_id = defect) = 1;
  begin
    perform public.sbuild_open_quality_defect(defect,project,zone,'Different','Visible separation',report);
    raise exception 'A conflicting request ID was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.sbuild_open_quality_defect('00000000-0000-4000-8000-000000000041',project,
      '00000000-0000-4000-8000-000000000023','Wrong zone','Description');
    raise exception 'Cross-project zone accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_assign_quality_defect(defect,1,'00000000-0000-4000-8000-000000000011');
    raise exception 'Worker assigned their own defect';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
do $$
declare
  defect constant uuid := '00000000-0000-4000-8000-000000000040';
begin
  begin
    perform public.sbuild_assign_quality_defect(defect,1,'00000000-0000-4000-8000-000000000013');
    raise exception 'Cross-project assignee was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_assign_quality_defect(defect,1,'00000000-0000-4000-8000-000000000015');
    raise exception 'Inactive assignee was accepted';
  exception when invalid_parameter_value then null;
  end;
  assert public.sbuild_assign_quality_defect(defect,1,'00000000-0000-4000-8000-000000000012') = 2;
  assert public.sbuild_submit_quality_defect_remediation(defect,2,'Joint repaired') = 3;
  begin
    perform public.sbuild_review_quality_defect(defect,3,true,'Own review');
    raise exception 'Assignee reviewed own remediation';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000014',true);
do $$
begin
  assert (select count(*) from public.sbuild_quality_defects) = 0;
  assert (select count(*) from public.sbuild_quality_defect_events) = 0;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  defect constant uuid := '00000000-0000-4000-8000-000000000040';
begin
  begin
    update public.sbuild_work_reports set status = 'owner_approved';
    raise exception 'Final approval bypassed a defect';
  exception when check_violation then null;
  end;
  begin
    update public.sbuild_work_reports set zone_id = '00000000-0000-4000-8000-000000000022';
    raise exception 'Changing a defect-linked report zone was allowed';
  exception when check_violation then null;
  end;
  assert public.sbuild_review_quality_defect(defect,3,false,'Recheck incomplete') = 4;
  begin
    perform public.sbuild_review_quality_defect(defect,3,true,'Stale request');
    raise exception 'A stale review was accepted';
  exception when serialization_failure then null;
  end;
  assert public.sbuild_assign_quality_defect(defect,4,'00000000-0000-4000-8000-000000000011') = 5;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
begin
  assert public.sbuild_submit_quality_defect_remediation('00000000-0000-4000-8000-000000000040',5,'Replaced the joint') = 6;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  defect constant uuid := '00000000-0000-4000-8000-000000000040';
begin
  assert public.sbuild_review_quality_defect(defect,6,true,'Repeat inspection passed') = 7;
  assert (select status = 'accepted' and revision = 7 and resolution = 'Replaced the joint'
    from public.sbuild_quality_defects where id = defect);
  assert (select array_agg(new_status order by revision) = array['opened','assigned','remediated','returned','assigned','remediated','accepted']
    from public.sbuild_quality_defect_events where defect_id = defect);
  update public.sbuild_work_reports set status = 'owner_approved';
  assert (select status from public.sbuild_work_reports) = 'owner_approved';
end
$$;
rollback;
