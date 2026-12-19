-- Use the disposable quality-checklist fixture after independent review and order checks.
begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000007051'),('00000000-0000-4000-8000-000000007052');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000007151','Director','owner',true),
 ('00000000-0000-4000-8000-000000007152','Plasterer','worker',true),
 ('00000000-0000-4000-8000-000000007153','Other site foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000007051','00000000-0000-4000-8000-000000007152'),
 ('00000000-0000-4000-8000-000000007052','00000000-0000-4000-8000-000000007153');
set local role authenticated;
select set_config('test.ambient.checklist','00000000-0000-4000-8000-000000007451',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007152',true);
insert into public.sbuild_quality_checklists(id,project_id,items,created_by,ordered_steps)
values (current_setting('test.ambient.checklist')::uuid,'00000000-0000-4000-8000-000000007051',
 '[{"text":"Verify substrate","done":false},{"text":"Measure ambient conditions","done":false}]',auth.uid(),true);

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007151',true);
do $$
declare
  target constant uuid := current_setting('test.ambient.checklist')::uuid;
begin
  begin
    perform public.sbuild_configure_checklist_ambient(target,2,10,12,40,65,'  ');
    raise exception 'Ambient tolerance had no project reference';
  exception when invalid_parameter_value then null; end;
  assert public.sbuild_configure_checklist_ambient(target,2,10,12,40,65,' Drawing S-04, detail 3 ');
  assert public.sbuild_configure_checklist_ambient(target,2,10,12,40,65,'Drawing S-04, detail 3');
  begin
    perform public.sbuild_configure_checklist_ambient(target,2,1,100,40,65,'Drawing S-04, detail 3');
    raise exception 'Caller widened the registered tolerance';
  exception when check_violation then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007153',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_quality_ambient_rules);
  begin
    perform public.sbuild_record_checklist_ambient(current_setting('test.ambient.checklist')::uuid,2,11,55);
    raise exception 'A manager from another project recorded the reading';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007152',true);
do $$
declare
  target constant uuid := current_setting('test.ambient.checklist')::uuid;
begin
  begin
    perform public.sbuild_configure_checklist_ambient(target,1,10,12,40,65,'Worker changed the rule');
    raise exception 'A nonmanager configured the ambient tolerance';
  exception when insufficient_privilege then null; end;
  update public.sbuild_quality_checklists set items = jsonb_set(items,'{0,done}','true') where id = target;
  begin
    update public.sbuild_quality_checklists set items = jsonb_set(items,'{1,done}','true') where id = target;
    raise exception 'A ambient check without any measurement was marked done';
  exception when check_violation then
    if sqlerrm <> 'Complete the ambient check only after an in-range measurement' then raise; end if;
  end;
  begin
    perform public.sbuild_record_checklist_ambient(target,2,'NaN'::numeric,55);
    raise exception 'A non-finite measurement was accepted';
  exception when invalid_parameter_value then null; end;
  assert public.sbuild_record_checklist_ambient(target,2,10,40);
  assert not public.sbuild_record_checklist_ambient(target,2,12.001,55);
  assert not public.sbuild_record_checklist_ambient(target,2,11,70);
  begin
    update public.sbuild_quality_checklists set items = jsonb_set(items,'{1,done}','true'),status = 'submitted' where id = target;
    raise exception 'An older passing reading overrode the latest out-of-range reading';
  exception when check_violation then
    if sqlerrm <> 'Complete the ambient check only after an in-range measurement' then raise; end if;
  end;
  assert public.sbuild_record_checklist_ambient(target,2,12,65);
  update public.sbuild_quality_checklists set items = jsonb_set(items,'{1,done}','true'),status = 'submitted' where id = target;
  assert (select array_agg(measured_c order by id) from public.sbuild_quality_ambient_readings
    where checklist_id = target) = array[10,12.001,11,12]::numeric[];
  begin
    perform public.sbuild_record_checklist_ambient(target,2,11,55);
    raise exception 'A reading was added after submission';
  exception when check_violation then null; end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007151',true);
update public.sbuild_quality_checklists set status = 'approved' where id = current_setting('test.ambient.checklist')::uuid;
do $$
begin
  assert exists (select 1 from public.sbuild_quality_checklists c join public.sbuild_quality_ambient_rules r
    on r.checklist_id = c.id where c.id = current_setting('test.ambient.checklist')::uuid
      and c.status = 'approved' and r.project_reference = 'Drawing S-04, detail 3' and r.min_c = 10 and r.max_c = 12);
end;
$$;
rollback;
