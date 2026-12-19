-- Run in the work photo evidence suite before adding payroll columns to work reports.
begin;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000009000'), ('00000000-0000-4000-8000-000000009001');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009002','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009003','Report author','worker',true),
 ('00000000-0000-4000-8000-000000009004','Coworker','worker',true),
 ('00000000-0000-4000-8000-000000009005','Foreign author','worker',true),
 ('00000000-0000-4000-8000-000000009006','Project client','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009000','00000000-0000-4000-8000-000000009002'),
 ('00000000-0000-4000-8000-000000009000','00000000-0000-4000-8000-000000009003'),
 ('00000000-0000-4000-8000-000000009000','00000000-0000-4000-8000-000000009004'),
 ('00000000-0000-4000-8000-000000009001','00000000-0000-4000-8000-000000009005'),
 ('00000000-0000-4000-8000-000000009000','00000000-0000-4000-8000-000000009006');
insert into public.sbuild_work_reports(id,project_id,worker_id,status) values
 ('00000000-0000-4000-8000-000000009010','00000000-0000-4000-8000-000000009000',
  '00000000-0000-4000-8000-000000009003','submitted'),
 ('00000000-0000-4000-8000-000000009011','00000000-0000-4000-8000-000000009001',
  '00000000-0000-4000-8000-000000009005','submitted');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009003',true);
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('sbuild-work-photos','00000000-0000-4000-8000-000000009000/00000000-0000-4000-8000-000000009010/00000000-0000-4000-8000-000000009020.jpg',
  auth.uid()::text,'{"mimetype":"image/jpeg","size":2000}'),
 ('sbuild-work-photos','00000000-0000-4000-8000-000000009000/00000000-0000-4000-8000-000000009010/00000000-0000-4000-8000-000000009021.jpg',
  auth.uid()::text,'{"mimetype":"image/jpeg","size":2100}');
select set_config('test.question.photo_a',public.sbuild_register_work_photo(
 '00000000-0000-4000-8000-000000009010',
 '00000000-0000-4000-8000-000000009000/00000000-0000-4000-8000-000000009010/00000000-0000-4000-8000-000000009020.jpg',
 'before','Original evidence')::text,true);
select public.sbuild_register_work_photo('00000000-0000-4000-8000-000000009010',
 '00000000-0000-4000-8000-000000009000/00000000-0000-4000-8000-000000009010/00000000-0000-4000-8000-000000009021.jpg',
 'after','After evidence');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009005',true);
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('sbuild-work-photos','00000000-0000-4000-8000-000000009001/00000000-0000-4000-8000-000000009011/00000000-0000-4000-8000-000000009022.jpg',
  auth.uid()::text,'{"mimetype":"image/jpeg","size":3000}');
select set_config('test.question.photo_b',public.sbuild_register_work_photo(
 '00000000-0000-4000-8000-000000009011',
 '00000000-0000-4000-8000-000000009001/00000000-0000-4000-8000-000000009011/00000000-0000-4000-8000-000000009022.jpg',
 'before','Foreign evidence')::text,true);

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009003',true);
do $$
declare
  photo constant uuid := current_setting('test.question.photo_a')::uuid;
  point constant uuid := '00000000-0000-4000-8000-000000009030';
begin
  assert public.sbuild_add_work_photo_question(point,photo,0.3,0.4,'  Verify joint  ') = point;
  assert public.sbuild_add_work_photo_question(point,photo,0.3,0.4,'Verify joint') = point;
  assert (select count(*) from public.sbuild_work_photo_questions) = 1;
  assert public.sbuild_record_work_photo_measurement(point,photo,'Wall width',2.125,'m') = point;
  assert public.sbuild_record_work_photo_measurement(point,photo,'Wall width',2.125,'m') = point;
  assert (select count(*) from public.sbuild_work_photo_measurements where photo_id = photo and value = 2.125) = 1;
  begin
    perform public.sbuild_record_work_photo_measurement(point,photo,'Wall width',2.126,'m');
    raise exception 'A different measurement overwrote the original';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_record_work_photo_measurement(gen_random_uuid(),photo,'Invalid',-1,'m');
    raise exception 'Negative dimensions were accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_add_work_photo_question(point,photo,0.3,0.5,'Changed input');
    raise exception 'A retry rewrote its existing photo question';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_add_work_photo_question(gen_random_uuid(),photo,0.9,0.4,'Off photo',0.2,0.2);
    raise exception 'A rectangle exceeded the normalized image bounds';
  exception when invalid_parameter_value then null; end;
end $$;

reset role;
update public.sbuild_work_reports set status = 'owner_approved' where id = '00000000-0000-4000-8000-000000009010';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009002',true);
do $$
declare
  photo constant uuid := current_setting('test.question.photo_a')::uuid;
  foreign_photo constant uuid := current_setting('test.question.photo_b')::uuid;
  rectangle constant uuid := '00000000-0000-4000-8000-000000009031';
begin
  assert (select count(*) from public.sbuild_work_photo_questions) = 1;
  assert public.sbuild_add_work_photo_question(rectangle,photo,0.4,0.4,'<b>Check junction</b>',0.3,0.1) = rectangle;
  assert exists (select 1 from public.sbuild_work_photo_measurements where photo_id = photo);
  begin
    perform public.sbuild_record_work_photo_measurement(rectangle,photo,'Late edit',2.5,'m');
    raise exception 'The approved report accepted a new dimension';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_record_work_photo_measurement(rectangle,foreign_photo,'Wrong project',1.1,'m');
    raise exception 'A foreign project photo accepted a measurement';
  exception when insufficient_privilege then null; end;
  assert exists (select 1 from public.sbuild_work_photo_questions where id = rectangle and photo_id = photo
    and width = 0.3 and height = 0.1 and note = '<b>Check junction</b>' and created_by = auth.uid());
  begin
    perform public.sbuild_add_work_photo_question(gen_random_uuid(),foreign_photo,0.3,0.4,'Other project');
    raise exception 'A foreman wrote a question on another project photo';
  exception when insufficient_privilege then null; end;
  begin
    update public.sbuild_work_photo_questions set note = 'Changed' where id = rectangle;
    raise exception 'Direct mutation changed an issued question';
  exception when insufficient_privilege then null; end;
end $$;

do $$
declare
  denied_actor uuid;
  photo constant uuid := current_setting('test.question.photo_a')::uuid;
begin
  foreach denied_actor in array array['00000000-0000-4000-8000-000000009004',
    '00000000-0000-4000-8000-000000009005','00000000-0000-4000-8000-000000009006']::uuid[] loop
    perform set_config('request.jwt.claim.sub',denied_actor::text,true);
    assert not exists (select 1 from public.sbuild_work_photo_questions);
    begin
      perform public.sbuild_add_work_photo_question(gen_random_uuid(),photo,0.3,0.4,'Forbidden scope');
      raise exception 'An unauthorized actor added a work photo question';
    exception when insufficient_privilege then null; end;
  end loop;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009003',true);
do $$ begin
  assert (select count(*) from public.sbuild_work_photo_questions) = 2;
end $$;
reset role;
delete from public.sbuild_project_members
  where project_id = '00000000-0000-4000-8000-000000009000'
    and user_id = '00000000-0000-4000-8000-000000009003';
set local role authenticated;
do $$ begin
  assert auth.uid() = '00000000-0000-4000-8000-000000009003';
  assert not exists (select 1 from public.sbuild_work_photo_questions);
  begin
    perform public.sbuild_add_work_photo_question(gen_random_uuid(),
      current_setting('test.question.photo_a')::uuid,0.3,0.4,'Revoked author');
    raise exception 'An already signed-in author retained revoked access';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
do $$ begin
  assert not has_table_privilege('anon','public.sbuild_work_photo_questions','SELECT');
  assert (select count(*) from public.sbuild_work_photos) = 3;
  assert (select sum((metadata ->> 'size')::int) from storage.objects where bucket_id = 'sbuild-work-photos') = 7100;
  assert (select status from public.sbuild_work_reports where id = '00000000-0000-4000-8000-000000009010') = 'owner_approved';
end $$;
rollback;
