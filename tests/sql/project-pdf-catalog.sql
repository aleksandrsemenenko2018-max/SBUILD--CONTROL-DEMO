begin;
insert into public.sbuild_projects (id) values
 ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
insert into public.sbuild_profiles (user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000000010','Project owner','owner',true),
 ('00000000-0000-4000-8000-000000000011','Worker','worker',true),
 ('00000000-0000-4000-8000-000000000012','Other project worker','worker',true),
 ('00000000-0000-4000-8000-000000000013','Inactive member','worker',false),
 ('00000000-0000-4000-8000-000000000014','Client member','client',true),
 ('00000000-0000-4000-8000-000000000015','Second owner','owner',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012'),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013'),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000014');
do $$
begin
  assert exists (select 1 from storage.buckets where id = 'sbuild-project-pdfs'
    and not public and file_size_limit = 15728640 and allowed_mime_types = array['application/pdf']);
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000010', true);
insert into public.sbuild_zones (id,project_id,name,kind) values
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','Floor 1','floor'),
 ('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000002','Other floor','floor');
insert into public.sbuild_zones (id,project_id,parent_id,name,kind) values
 ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000021','Plant room','room'),
 ('00000000-0000-4000-8000-000000000024','00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000023','Other room','room');

do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000000001';
  rid constant uuid := '00000000-0000-4000-8000-000000000022';
  owner_actor constant text := '00000000-0000-4000-8000-000000000010';
  room_pdf constant text := pid || '/' || rid || '/00000000-0000-4000-8000-000000000031.pdf';
  project_pdf constant text := pid || '/project/00000000-0000-4000-8000-000000000032.pdf';
  unregistered_pdf constant text := pid || '/project/00000000-0000-4000-8000-000000000033.pdf';
  original uuid;
  invalid_path text;
  invalid_metadata jsonb;
  idx integer := 40;
begin
  begin
    perform public.sbuild_register_project_pdf(pid,rid,room_pdf,'Missing upload');
    raise exception 'Registered a missing object';
  exception when check_violation then null;
  end;

  foreach invalid_path in array array[
    pid || '/00000000-0000-4000-8000-000000000024/00000000-0000-4000-8000-000000000031.pdf',
    pid || '/00000000-0000-4000-8000-000000000021/00000000-0000-4000-8000-000000000031.pdf',
    pid || '/project/../00000000-0000-4000-8000-000000000031.pdf',
    pid || '/project/00000000-0000-4000-8000-000000000031.png'
  ] loop
    begin
      insert into storage.objects(bucket_id,name,owner_id,metadata)
      values ('sbuild-project-pdfs',invalid_path,owner_actor,'{"mimetype":"application/pdf","size":15}');
      raise exception 'Accepted invalid path: %', invalid_path;
    exception when insufficient_privilege then null;
    end;
  end loop;

  insert into storage.objects(bucket_id,name,owner_id,metadata) values
    ('sbuild-project-pdfs',room_pdf,owner_actor,'{"mimetype":"application/pdf","size":15728640}'),
    ('sbuild-project-pdfs',project_pdf,owner_actor,'{"mimetype":"application/pdf","size":5}'),
    ('sbuild-project-pdfs',unregistered_pdf,owner_actor,'{"mimetype":"application/pdf","size":15}'),
    ('unrelated-bucket','unrelated.txt',owner_actor,'{"mimetype":"text/plain","size":3}');
  assert exists (select 1 from storage.objects where bucket_id = 'sbuild-project-pdfs' and name = unregistered_pdf);
  assert not exists (select 1 from public.sbuild_project_pdfs);

  foreach invalid_metadata in array array[
    '{"mimetype":"image/png","size":5}'::jsonb,
    '{"mimetype":"application/pdf","size":4}'::jsonb,
    '{"mimetype":"application/pdf","size":15728641}'::jsonb,
    '{"mimetype":"application/pdf","size":"not-a-size"}'::jsonb
  ] loop
    idx := idx + 1;
    invalid_path := pid || '/project/00000000-0000-4000-8000-0000000000' || idx || '.pdf';
    insert into storage.objects(bucket_id,name,owner_id,metadata)
    values ('sbuild-project-pdfs',invalid_path,owner_actor,invalid_metadata);
    begin
      perform public.sbuild_register_project_pdf(pid,null,invalid_path,'Invalid metadata');
      raise exception 'Accepted invalid metadata: %', invalid_metadata;
    exception when check_violation then null;
    end;
  end loop;
  begin
    perform public.sbuild_register_project_pdf(pid,null,room_pdf,'Wrong room');
    raise exception 'Accepted different room than object path';
  exception when check_violation then null;
  end;
  begin
    perform public.sbuild_register_project_pdf(pid,rid,room_pdf,E'Invalid\nTitle');
    raise exception 'Accepted a control character in the title';
  exception when check_violation then null;
  end;

  original := public.sbuild_register_project_pdf(pid,rid,room_pdf,'  Plant room plans  ');
  assert public.sbuild_register_project_pdf(pid,rid,room_pdf,'Plant room plans') = original;
  perform public.sbuild_register_project_pdf(pid,null,project_pdf,'Facade drawings');
  begin
    perform public.sbuild_register_project_pdf(pid,rid,room_pdf,'Renamed without replacement');
    raise exception 'Reused registered storage object with changed metadata';
  exception when unique_violation then null;
  end;
  assert exists (select 1 from public.sbuild_project_pdfs where id = original and title = 'Plant room plans'
    and room_id = rid and project_id = pid and file_size = 15728640);
  assert exists (select 1 from storage.objects where bucket_id = 'sbuild-project-pdfs' and name = room_pdf);
  begin
    insert into storage.objects(bucket_id,name,owner_id,metadata)
    values ('sbuild-project-pdfs',room_pdf,owner_actor,'{"mimetype":"application/pdf","size":1}')
    on conflict (bucket_id,name) do update set metadata = excluded.metadata;
    raise exception 'Overwrote an issued PDF';
  exception when insufficient_privilege then null;
  end;
  update storage.objects set metadata = '{}' where bucket_id = 'sbuild-project-pdfs';
  assert not found;
  delete from storage.objects where bucket_id = 'sbuild-project-pdfs';
  assert not found;
  begin
    update public.sbuild_project_pdfs set title = 'Changed';
    raise exception 'Updated immutable catalog metadata';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from storage.objects where bucket_id = 'unrelated-bucket') = 1;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000000001';
  path constant text := pid || '/project/00000000-0000-4000-8000-000000000033.pdf';
begin
  assert (select count(*) from public.sbuild_project_pdfs) = 2;
  assert (select count(*) from storage.objects where bucket_id = 'sbuild-project-pdfs') = 2;
  begin
    perform public.sbuild_register_project_pdf(pid,null,path,'Worker attempt');
    raise exception 'Worker registered a project PDF';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects(bucket_id,name,owner_id,metadata)
    values ('sbuild-project-pdfs',pid || '/project/00000000-0000-4000-8000-000000000066.pdf',
      '00000000-0000-4000-8000-000000000011','{"mimetype":"application/pdf","size":42}');
    raise exception 'Worker uploaded a PDF';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000014', true);
do $$
begin
  assert not exists (select 1 from public.sbuild_project_pdfs);
  assert not exists (select 1 from storage.objects where bucket_id = 'sbuild-project-pdfs');
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000015', true);
do $$
begin
  assert not exists (select 1 from storage.objects where bucket_id = 'sbuild-project-pdfs'
    and name = '00000000-0000-4000-8000-000000000001/project/00000000-0000-4000-8000-000000000033.pdf');
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000012', true);
do $$
begin
  assert not exists (select 1 from public.sbuild_project_pdfs);
  assert not exists (select 1 from storage.objects where bucket_id = 'sbuild-project-pdfs');
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000013', true);
do $$
begin
  assert not exists (select 1 from public.sbuild_project_pdfs);
  assert not exists (select 1 from storage.objects where bucket_id = 'sbuild-project-pdfs');
end
$$;

reset role;
delete from public.sbuild_project_members where user_id = '00000000-0000-4000-8000-000000000011';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);
do $$
begin
  assert not exists (select 1 from public.sbuild_project_pdfs);
  assert not exists (select 1 from storage.objects where bucket_id = 'sbuild-project-pdfs');
end
$$;

set local role anon;
do $$
begin
  assert not exists (select 1 from storage.objects where bucket_id = 'sbuild-project-pdfs');
  begin
    perform public.sbuild_register_project_pdf(null,null,null,null);
    raise exception 'Anonymous user can invoke the registration function';
  exception when insufficient_privilege then null;
  end;
end
$$;
rollback;
