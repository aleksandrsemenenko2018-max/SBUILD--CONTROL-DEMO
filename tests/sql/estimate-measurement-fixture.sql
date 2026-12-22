-- Disposable local cluster only. Purpose-built role/project and document data.
do $$
begin
  if current_database() <> 'sbuild_estimate_measurements_test' then
    raise exception 'Use a new disposable database named sbuild_estimate_measurements_test';
  end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000020010','Draft owner','owner',true),
 ('00000000-0000-4000-8000-000000020011','Project member','worker',true),
 ('00000000-0000-4000-8000-000000020012','Another owner','owner',true);
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000020001'),
 ('00000000-0000-4000-8000-000000020002');
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000020001','00000000-0000-4000-8000-000000020011');
insert into public.sbuild_zones(id,project_id,kind,name,parent_id) values
 ('00000000-0000-4000-8000-000000020003','00000000-0000-4000-8000-000000020001','floor','F1',null),
 ('00000000-0000-4000-8000-000000020004','00000000-0000-4000-8000-000000020001','room','R1','00000000-0000-4000-8000-000000020003');
insert into public.sbuild_project_pdfs(id,project_id,room_id,storage_path,title,uploaded_by,file_size) values
 ('00000000-0000-4000-8000-000000020005','00000000-0000-4000-8000-000000020001','00000000-0000-4000-8000-000000020004','local/a','Synthetic plan','00000000-0000-4000-8000-000000020010',100),
 ('00000000-0000-4000-8000-000000020006','00000000-0000-4000-8000-000000020002',null,'local/b','Other project','00000000-0000-4000-8000-000000020010',100);
