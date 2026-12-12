begin;
insert into public.sbuild_projects values ('00000000-0000-4000-8000-000000009001'),
  ('00000000-0000-4000-8000-000000009002');
insert into public.sbuild_profiles values
  ('00000000-0000-4000-8000-000000009101', 'Recovery author', 'worker', true),
  ('00000000-0000-4000-8000-000000009102', 'Recovery outsider', 'worker', true);
insert into public.sbuild_project_members values
  ('00000000-0000-4000-8000-000000009001', '00000000-0000-4000-8000-000000009101'),
  ('00000000-0000-4000-8000-000000009002', '00000000-0000-4000-8000-000000009102');
insert into public.sbuild_work_reports values
  ('00000000-0000-4000-8000-000000009200', null, '00000000-0000-4000-8000-000000009001',
   '00000000-0000-4000-8000-000000009101', 'submitted');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000009101', true);
insert into storage.objects (bucket_id, name, owner_id, metadata) values (
  'sbuild-work-photos', :'photo_path', auth.uid()::text,
  jsonb_build_object('mimetype', 'image/png', 'size', :'photo_size'::int)
);
select public.sbuild_register_work_photo(
  '00000000-0000-4000-8000-000000009200', :'photo_path', 'before', 'rehearsal evidence'
);
commit;
