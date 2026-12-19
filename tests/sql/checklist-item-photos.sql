-- Run after checklist review and work photo evidence, using the disposable base report shape.
begin;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000009110'), ('00000000-0000-4000-8000-000000009111');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009112','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009113','Author','worker',true),
 ('00000000-0000-4000-8000-000000009114','Coworker','worker',true),
 ('00000000-0000-4000-8000-000000009115','Foreign worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009110','00000000-0000-4000-8000-000000009112'),
 ('00000000-0000-4000-8000-000000009110','00000000-0000-4000-8000-000000009113'),
 ('00000000-0000-4000-8000-000000009110','00000000-0000-4000-8000-000000009114'),
 ('00000000-0000-4000-8000-000000009111','00000000-0000-4000-8000-000000009115');
insert into public.sbuild_work_reports(id,project_id,worker_id,status) values
 ('00000000-0000-4000-8000-000000009116','00000000-0000-4000-8000-000000009110',
  '00000000-0000-4000-8000-000000009113','submitted'),
 ('00000000-0000-4000-8000-000000009117','00000000-0000-4000-8000-000000009110',
  '00000000-0000-4000-8000-000000009113','submitted'),
 ('00000000-0000-4000-8000-000000009118','00000000-0000-4000-8000-000000009111',
  '00000000-0000-4000-8000-000000009115','submitted');

-- Register the shape of existing private photos using authoritative report foreign keys.
insert into public.sbuild_work_photos(id,project_id,report_id,uploaded_by,stage,storage_path) values
 ('00000000-0000-4000-8000-000000009120','00000000-0000-4000-8000-000000009110',
  '00000000-0000-4000-8000-000000009116','00000000-0000-4000-8000-000000009113','before',
  '00000000-0000-4000-8000-000000009110/00000000-0000-4000-8000-000000009116/00000000-0000-4000-8000-000000009122.jpg'),
 ('00000000-0000-4000-8000-000000009121','00000000-0000-4000-8000-000000009110',
  '00000000-0000-4000-8000-000000009117','00000000-0000-4000-8000-000000009113','before',
  '00000000-0000-4000-8000-000000009110/00000000-0000-4000-8000-000000009117/00000000-0000-4000-8000-000000009123.jpg'),
 ('00000000-0000-4000-8000-000000009124','00000000-0000-4000-8000-000000009111',
  '00000000-0000-4000-8000-000000009118','00000000-0000-4000-8000-000000009115','before',
  '00000000-0000-4000-8000-000000009111/00000000-0000-4000-8000-000000009118/00000000-0000-4000-8000-000000009125.jpg');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009113',true);
insert into public.sbuild_quality_checklists(id,project_id,report_id,items,status,created_by) values
 ('00000000-0000-4000-8000-000000009130','00000000-0000-4000-8000-000000009110',
  '00000000-0000-4000-8000-000000009116',
  '[{"text":"Inspect prepared frame","done":false},{"text":"Inspect prepared frame","done":false}]','draft',auth.uid()),
 ('00000000-0000-4000-8000-000000009131','00000000-0000-4000-8000-000000009110',
  '00000000-0000-4000-8000-000000009116','[{"text":"Preexisting review","done":true}]','submitted',auth.uid());
do $$
declare
  checklist constant uuid := '00000000-0000-4000-8000-000000009130';
  photo constant uuid := '00000000-0000-4000-8000-000000009120';
  unrelated_photo uuid;
begin
  foreach unrelated_photo in array array['00000000-0000-4000-8000-000000009121',
    '00000000-0000-4000-8000-000000009124']::uuid[] loop
    begin
      perform public.sbuild_link_checklist_item_photo(checklist,2,unrelated_photo);
      raise exception 'The checklist accepted a photo from another report';
    exception when insufficient_privilege then null; end;
  end loop;
  begin
    perform public.sbuild_link_checklist_item_photo(checklist,3,photo);
    raise exception 'A missing item received evidence';
  exception when invalid_parameter_value then null; end;
  assert public.sbuild_link_checklist_item_photo(checklist,2,photo);
  assert public.sbuild_link_checklist_item_photo(checklist,2,photo);
  assert (select count(*) from public.sbuild_checklist_item_photos) = 1;
  assert exists (select 1 from public.sbuild_checklist_item_photos where checklist_id = checklist
    and item_number = 2 and photo_id = photo and item_definition = '{"text":"Inspect prepared frame"}'::jsonb
    and linked_by = auth.uid());
  update public.sbuild_quality_checklists set items =
    '[{"text":"Inspect prepared frame","done":true},{"text":"Inspect prepared frame","done":true}]', status = 'submitted'
    where id = checklist;
  assert public.sbuild_link_checklist_item_photo(checklist,2,photo);
  begin
    perform public.sbuild_link_checklist_item_photo(checklist,1,photo);
    raise exception 'A submitted item accepted new evidence';
  exception when check_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009112',true);
do $$
declare
  historical constant uuid := '00000000-0000-4000-8000-000000009131';
begin
  update public.sbuild_quality_checklists set status = 'approved'
    where id in (historical, '00000000-0000-4000-8000-000000009130');
  assert (select status from public.sbuild_quality_checklists where id = historical) = 'approved';
  assert (select count(*) from public.sbuild_checklist_item_photos) = 1;
  begin
    perform public.sbuild_link_checklist_item_photo(historical,1,'00000000-0000-4000-8000-000000009120');
    raise exception 'An approved checklist accepted retroactive evidence';
  exception when check_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009114',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_checklist_item_photos);
  begin
    perform public.sbuild_link_checklist_item_photo('00000000-0000-4000-8000-000000009130',2,
      '00000000-0000-4000-8000-000000009120');
    raise exception 'A coworker accessed another worker evidence';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
