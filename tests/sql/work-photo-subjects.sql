-- Isolated work-photo fixture after work_photo_subjects.sql.
begin;
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000007901');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000007911','Photo author','worker',true),
 ('00000000-0000-4000-8000-000000007912','Other worker','worker',true),
 ('00000000-0000-4000-8000-000000007913','Site foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000007901','00000000-0000-4000-8000-000000007911'),
 ('00000000-0000-4000-8000-000000007901','00000000-0000-4000-8000-000000007912'),
 ('00000000-0000-4000-8000-000000007901','00000000-0000-4000-8000-000000007913');
insert into public.sbuild_work_reports(id,project_id,worker_id,status)
values ('00000000-0000-4000-8000-000000007921','00000000-0000-4000-8000-000000007901',
 '00000000-0000-4000-8000-000000007911','submitted');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007913',true);
select public.sbuild_set_work_photo_requirements('00000000-0000-4000-8000-000000007921',false,false,false,false);
select public.sbuild_set_work_photo_subject_requirements('00000000-0000-4000-8000-000000007921',
  array['electrical_wiring','plumbing_communications','waterproofing']);
reset role;
do $$
begin
  begin
    update public.sbuild_work_reports set status = 'owner_approved'
      where id = '00000000-0000-4000-8000-000000007921';
    raise exception 'Approval succeeded without the selected evidence subjects';
  exception when check_violation then
    if sqlerrm <> 'Required hidden work photo subjects are missing' then raise; end if;
  end;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007911',true);
do $$
declare
  rid constant uuid := '00000000-0000-4000-8000-000000007921';
  root constant text := '00000000-0000-4000-8000-000000007901/00000000-0000-4000-8000-000000007921/';
  subjects constant text[] := array['electrical_wiring','plumbing_communications','waterproofing'];
  path text;
  photo_id uuid;
begin
  begin
    perform public.sbuild_set_work_photo_subject_requirements(rid,array[]::text[]);
    raise exception 'The report author removed the manager’s evidence requirements';
  exception when insufficient_privilege then null; end;
  for index in 1..4 loop
    path := root || '00000000-0000-4000-8000-00000000793' || index || '.jpg';
    insert into storage.objects(bucket_id,name,owner_id,metadata)
      values ('sbuild-work-photos',path,auth.uid()::text,'{"mimetype":"image/jpeg","size":1000}');
    if index <= 3 then
      photo_id := public.sbuild_register_work_photo_v2(rid,path,'hidden_before_close','Test photo',subjects[index]);
      assert public.sbuild_register_work_photo_v2(rid,path,'hidden_before_close','Test photo',subjects[index]) = photo_id;
    else
      photo_id := public.sbuild_register_work_photo(rid,path,'hidden_before_close','Legacy photo');
      begin
        perform public.sbuild_register_work_photo_v2(rid,path,'hidden_before_close','Legacy photo','waterproofing');
        raise exception 'Legacy evidence was retrospectively reclassified';
      exception when unique_violation then null; end;
    end if;
  end loop;
  begin
    perform public.sbuild_register_work_photo_v2(rid,root || '00000000-0000-4000-8000-000000007931.jpg',
      'hidden_before_close','Test photo','plumbing_communications');
    raise exception 'Existing wiring evidence changed subjects';
  exception when unique_violation then null; end;
  assert (select array_agg(evidence_subject order by storage_path) from public.sbuild_work_photos where report_id = rid)
    is not distinct from array['electrical_wiring','plumbing_communications','waterproofing',null]::text[];
  for detail_index in 1..3 loop
    path := root || '00000000-0000-4000-8000-00000000794' || detail_index || '.jpg';
    insert into storage.objects(bucket_id,name,owner_id,metadata)
      values ('sbuild-work-photos',path,auth.uid()::text,'{"mimetype":"image/jpeg","size":1200}');
    photo_id := public.sbuild_register_work_photo_v2(rid,path,'after','Detail',
      (array['corner','joint','abutment'])[detail_index]);
    assert (select evidence_subject from public.sbuild_work_photos where id = photo_id)
      = (array['corner','joint','abutment'])[detail_index];
  end loop;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007912',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_work_photos where evidence_subject is not null);
  begin
    perform public.sbuild_register_work_photo_v2('00000000-0000-4000-8000-000000007921',
      '00000000-0000-4000-8000-000000007901/00000000-0000-4000-8000-000000007921/00000000-0000-4000-8000-000000007931.jpg',
      'hidden_before_close','Test photo','electrical_wiring');
    raise exception 'Coworker registered another author’s evidence';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
update public.sbuild_work_reports set status = 'owner_approved'
  where id = '00000000-0000-4000-8000-000000007921';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007913',true);
do $$
begin
  begin
    perform public.sbuild_set_work_photo_subject_requirements('00000000-0000-4000-8000-000000007921',array[]::text[]);
    raise exception 'Approved report requirements were editable';
  exception when check_violation then null; end;
end;
$$;
rollback;
