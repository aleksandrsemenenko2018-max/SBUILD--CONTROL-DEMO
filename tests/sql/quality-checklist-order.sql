-- Disposable ordered-checklist scenario, with existing report-link and independent-review rules.
begin;
insert into public.sbuild_projects values ('00000000-0000-4000-8000-000000007021');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000007121','Director','owner',true),
 ('00000000-0000-4000-8000-000000007122','Checklist author','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000007021','00000000-0000-4000-8000-000000007122');
insert into public.sbuild_zones(id,project_id,name)
values ('00000000-0000-4000-8000-000000007221','00000000-0000-4000-8000-000000007021','Room');
insert into public.sbuild_work_reports(id,zone_id,project_id,worker_id,status)
values ('00000000-0000-4000-8000-000000007321','00000000-0000-4000-8000-000000007221',
 '00000000-0000-4000-8000-000000007021','00000000-0000-4000-8000-000000007122','submitted');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007122',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000007021';
  zone constant uuid := '00000000-0000-4000-8000-000000007221';
  report constant uuid := '00000000-0000-4000-8000-000000007321';
  ordered constant uuid := '00000000-0000-4000-8000-000000007421';
  unordered constant uuid := '00000000-0000-4000-8000-000000007422';
  steps constant jsonb := '[{"text":"Inspect substrate","done":false},{"text":"Prime","done":false},{"text":"Inspect coat","done":false}]';
begin
  begin
    insert into public.sbuild_quality_checklists(id,project_id,zone_id,report_id,items,created_by,ordered_steps)
    values (ordered,pid,zone,report,jsonb_set(steps,'{0,done}','true'),auth.uid(),true);
    raise exception 'A pre-completed ordered checklist was accepted at registration';
  exception when check_violation then
    if sqlerrm <> 'An ordered checklist must start as an unchecked draft' then raise; end if;
  end;

  insert into public.sbuild_quality_checklists(id,project_id,zone_id,report_id,items,created_by,ordered_steps)
  values (ordered,pid,zone,report,steps,auth.uid(),true);
  insert into public.sbuild_quality_checklists(id,project_id,zone_id,report_id,items,created_by)
  values (unordered,pid,zone,report,steps,auth.uid());

  begin
    update public.sbuild_quality_checklists set items = jsonb_set(steps,'{1,done}','true') where id = ordered;
    raise exception 'A later ordered step was accepted before the first step';
  exception when check_violation then
    if sqlerrm <> 'Complete earlier checklist steps before marking later steps done' then raise; end if;
  end;
  begin
    update public.sbuild_quality_checklists set ordered_steps = false,items = jsonb_set(steps,'{2,done}','true')
    where id = ordered;
    raise exception 'A caller disabled order to skip ahead';
  exception when check_violation then
    if sqlerrm <> 'The checklist order rule is fixed at registration' then raise; end if;
  end;
  update public.sbuild_quality_checklists set items = jsonb_set(steps,'{2,done}','true') where id = unordered;
  assert exists (select 1 from public.sbuild_quality_checklists c
    where c.id = unordered and not ordered_steps and c.items #>> '{2,done}' = 'true');

  update public.sbuild_quality_checklists set items = jsonb_set(jsonb_set(steps,'{0,done}','true'),'{1,done}','true')
  where id = ordered;
  begin
    update public.sbuild_quality_checklists set items = jsonb_set(items,'{0,done}','false') where id = ordered;
    raise exception 'A prerequisite was cleared while a later step remained marked';
  exception when check_violation then
    if sqlerrm <> 'Complete earlier checklist steps before marking later steps done' then raise; end if;
  end;
  update public.sbuild_quality_checklists set items = jsonb_set(items,'{1,done}','false') where id = ordered;
  update public.sbuild_quality_checklists set items = jsonb_set(jsonb_set(items,'{1,done}','true'),'{2,done}','true'),
    status = 'submitted' where id = ordered;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007121',true);
update public.sbuild_quality_checklists set status = 'approved' where id = '00000000-0000-4000-8000-000000007421';
do $$
begin
  assert exists (select 1 from public.sbuild_quality_checklists
    where id = '00000000-0000-4000-8000-000000007421' and status = 'approved' and ordered_steps and reviewed_by = auth.uid());
  assert (select count(*) from public.sbuild_quality_checklist_review_events
    where checklist_id = '00000000-0000-4000-8000-000000007421') = 2;
end;
$$;
rollback;
