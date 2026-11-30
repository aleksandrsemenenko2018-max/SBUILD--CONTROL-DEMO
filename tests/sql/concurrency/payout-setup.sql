begin;
do $$ begin
  if current_database() <> 'sbuild_work_assignment_test'
    or to_regclass('public.sbuild_work_photo_rechecks') is null then
    raise exception 'Use the fresh disposable work assignment fixture';
  end if;
end $$;
insert into public.sbuild_projects (id,name) values ('00000000-0000-4000-8000-000000006101','Synthetic concurrency project');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000006102','Synthetic owner','owner',true),
 ('00000000-0000-4000-8000-000000006103','Synthetic worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000006101','00000000-0000-4000-8000-000000006103');
insert into public.sbuild_work_reports (id,project_id,worker_id,status,work_date,quantity,worker_rate)
values ('00000000-0000-4000-8000-000000006104','00000000-0000-4000-8000-000000006101',
 '00000000-0000-4000-8000-000000006103','foreman_approved','2025-06-11',4,75);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000006102',true);
select public.sbuild_set_work_photo_requirements('00000000-0000-4000-8000-000000006104',
  false,false,false,false,false);
reset role;
update public.sbuild_work_reports set status = 'owner_approved'
where id = '00000000-0000-4000-8000-000000006104';
commit;
