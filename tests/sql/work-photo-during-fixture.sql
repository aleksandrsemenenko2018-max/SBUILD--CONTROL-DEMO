-- Seed a report that predates the new requirement in the disposable work suite.
begin;
insert into public.sbuild_projects (id, name) values ('00000000-0000-4000-8000-000000005601', 'During-photo fixture');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000005602', 'Director', 'owner', true),
 ('00000000-0000-4000-8000-000000005603', 'Worker', 'worker', true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000005601', '00000000-0000-4000-8000-000000005603');
insert into public.sbuild_work_reports (id, project_id, worker_id, status)
values ('00000000-0000-4000-8000-000000005604', '00000000-0000-4000-8000-000000005601',
 '00000000-0000-4000-8000-000000005603', 'foreman_approved');
commit;
