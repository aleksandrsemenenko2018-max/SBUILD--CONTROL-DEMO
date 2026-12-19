-- All UUIDs, paths and data are synthetic; there are no hosted accounts.
begin;
insert into public.sbuild_projects values ('00000000-0000-4000-8000-000000009001'),
 ('00000000-0000-4000-8000-000000009002');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009101','Recovery author','worker',true),
 ('00000000-0000-4000-8000-000000009102','Recovery outsider','worker',true),
 ('00000000-0000-4000-8000-000000009103','Recovery owner','owner',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009001','00000000-0000-4000-8000-000000009101'),
 ('00000000-0000-4000-8000-000000009002','00000000-0000-4000-8000-000000009102');
insert into public.sbuild_work_reports values
 ('00000000-0000-4000-8000-000000009200',null,'00000000-0000-4000-8000-000000009001',
  '00000000-0000-4000-8000-000000009101','submitted');
insert into public.sbuild_project_contacts values
 ('00000000-0000-4000-8000-000000009400','00000000-0000-4000-8000-000000009001','designer');
insert into public.sbuild_questions values
 ('00000000-0000-4000-8000-000000009401','00000000-0000-4000-8000-000000009001',
  '00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000009400','designer','draft');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009101',true);
insert into storage.objects (bucket_id,name,owner_id,metadata) values
 ('sbuild-work-photos',:'photo_path',auth.uid()::text,jsonb_build_object('mimetype','image/png','size',:'photo_size'::int)),
 ('sbuild-question-media',:'question_path',auth.uid()::text,jsonb_build_object('mimetype','application/pdf','size',:'question_size'::int));
select public.sbuild_register_work_photo(
 '00000000-0000-4000-8000-000000009200',:'photo_path','before','rehearsal evidence');
insert into public.sbuild_question_messages values
 ('00000000-0000-4000-8000-000000009402','00000000-0000-4000-8000-000000009401',auth.uid(),null,:'question_path');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009103',true);
insert into storage.objects (bucket_id,name,owner_id,metadata) values
 ('sbuild-receipts',:'receipt_path',auth.uid()::text,jsonb_build_object('mimetype','image/png','size',:'receipt_size'::int)),
 ('sbuild-project-pdfs',:'pdf_path',auth.uid()::text,jsonb_build_object('mimetype','application/pdf','size',:'pdf_size'::int));
select public.sbuild_register_project_pdf('00000000-0000-4000-8000-000000009001',null,:'pdf_path','Synthetic drawing');
reset role;
update public.sbuild_questions set status='sent';
insert into public.sbuild_expenses values
 ('00000000-0000-4000-8000-000000009403','00000000-0000-4000-8000-000000009001',
  'Synthetic receipt',125.27,:'receipt_path','2026-11-23');
commit;
