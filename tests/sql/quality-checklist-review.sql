-- Run after quality-report-link-fixture.sql, quality_report_link.sql and quality_checklist_review.sql.
begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000007001'),('00000000-0000-4000-8000-000000007002');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000007101','Director','owner',true),
 ('00000000-0000-4000-8000-000000007102','Report author','worker',true),
 ('00000000-0000-4000-8000-000000007103','Other project foreman','foreman',true),
 ('00000000-0000-4000-8000-000000007104','First project foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000007001','00000000-0000-4000-8000-000000007102'),
 ('00000000-0000-4000-8000-000000007002','00000000-0000-4000-8000-000000007103'),
 ('00000000-0000-4000-8000-000000007001','00000000-0000-4000-8000-000000007104');
insert into public.sbuild_zones (id,project_id,name) values
 ('00000000-0000-4000-8000-000000007201','00000000-0000-4000-8000-000000007001','Room');
insert into public.sbuild_work_reports(id,zone_id,project_id,worker_id,status) values
 ('00000000-0000-4000-8000-000000007301','00000000-0000-4000-8000-000000007201',
  '00000000-0000-4000-8000-000000007001','00000000-0000-4000-8000-000000007102','foreman_approved');

do $$
begin
  assert not has_table_privilege('authenticated','public.sbuild_quality_checklist_review_events','INSERT,UPDATE,DELETE');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007101',true);
insert into public.sbuild_quality_checklists(id,project_id,zone_id,report_id,items,created_by)
values ('00000000-0000-4000-8000-000000007401','00000000-0000-4000-8000-000000007001',
  '00000000-0000-4000-8000-000000007201','00000000-0000-4000-8000-000000007301',
  '[{"text":"Check before covering","done":false}]',auth.uid());
do $$
begin
  begin
    update public.sbuild_quality_checklists set status = 'approved';
    raise exception 'Manager approved an unsubmitted draft';
  exception when check_violation then null;
  end;
  begin
    update public.sbuild_quality_checklists set reviewed_by = auth.uid();
    raise exception 'Caller could supply a review actor';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007102',true);
do $$
begin
  begin
    update public.sbuild_quality_checklists set status = 'submitted',items = '[{"text":"Easier step","done":true}]';
    raise exception 'Report author replaced a registered check';
  exception when check_violation then null;
  end;
  update public.sbuild_quality_checklists set status = 'submitted';
  assert found, 'report author can submit a manager-created checklist for their own report';
  assert (select submitted_by = auth.uid() from public.sbuild_quality_checklists);
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007103',true);
do $$
begin
  assert (select count(*) from public.sbuild_quality_checklist_review_events) = 0;
  update public.sbuild_quality_checklists set status = 'approved';
  assert not found, 'cross-project manager cannot change evidence';
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007101',true);
do $$
begin
  begin
    update public.sbuild_quality_checklists set status = 'approved';
    raise exception 'Incomplete evidence was approved';
  exception when check_violation then null;
  end;
  begin
    update public.sbuild_quality_checklists set status = 'approved',items = '[{"text":"Check before covering","done":true}]';
    raise exception 'Review was allowed to rewrite the submitted evidence';
  exception when check_violation then null;
  end;
  begin
    update public.sbuild_quality_checklists set status = 'returned';
    raise exception 'Checklist was returned without a reason';
  exception when check_violation then null;
  end;
  update public.sbuild_quality_checklists set status = 'returned',review_note = 'Confirm the first check';
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007102',true);
update public.sbuild_quality_checklists set status = 'submitted',items = '[{"text":"Check before covering","done":true}]';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007101',true);
do $$
begin
  update public.sbuild_quality_checklists set status = 'approved';
  assert (select submitted_by = '00000000-0000-4000-8000-000000007102' and reviewed_by = auth.uid()
    and status = 'approved' from public.sbuild_quality_checklists);
  assert (select array_agg(to_status order by id) = array['submitted','returned','submitted','approved']
    from public.sbuild_quality_checklist_review_events);
  begin
    update public.sbuild_quality_checklists set status = 'draft';
    raise exception 'Approved evidence could be changed';
  exception when check_violation then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007104',true);
insert into public.sbuild_quality_checklists(id,project_id,zone_id,items,created_by,status)
values ('00000000-0000-4000-8000-000000007402','00000000-0000-4000-8000-000000007001',
  '00000000-0000-4000-8000-000000007201','[{"text":"Independent review","done":true}]',auth.uid(),'submitted');
do $$
begin
  begin
    update public.sbuild_quality_checklists set status = 'approved'
    where id = '00000000-0000-4000-8000-000000007402';
    raise exception 'Manager approved their own submission';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;
update public.sbuild_work_reports set status = 'owner_approved';
do $$
begin
  assert (select status from public.sbuild_work_reports) = 'owner_approved';
end
$$;
rollback;
