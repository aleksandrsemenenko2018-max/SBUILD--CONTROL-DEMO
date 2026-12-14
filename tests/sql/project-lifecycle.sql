begin;
insert into public.sbuild_projects(id,name,status) values
 ('00000000-0000-4000-8000-000000008901','Lifecycle fixture','active'),
 ('00000000-0000-4000-8000-000000008902','Separate fixture','active');
insert into public.sbuild_zones(id,project_id,name) values
 ('00000000-0000-4000-8000-000000008903','00000000-0000-4000-8000-000000008901','Existing zone');
insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000008904','Lifecycle owner','owner',true),
 ('00000000-0000-4000-8000-000000008905','Assigned lifecycle worker','worker',true);
insert into public.sbuild_project_members(project_id,user_id) values
 ('00000000-0000-4000-8000-000000008901','00000000-0000-4000-8000-000000008905');
set local role authenticated;
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000008901';
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008905',true);
  begin
    perform public.sbuild_change_project_status(project,'active','completed');
    raise exception 'A worker changed the lifecycle status';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008904',true);
  assert public.sbuild_change_project_status(project,'active','completed') = 'completed';
  assert public.sbuild_change_project_status(project,'active','completed') = 'completed';
  assert exists (select 1 from public.sbuild_zones where project_id = project);
  assert public.sbuild_change_project_status(project,'completed','active') = 'active';
end;
$$;
reset role;
do $$
begin
  assert (select count(*) from public.sbuild_projects where id in (
    '00000000-0000-4000-8000-000000008901','00000000-0000-4000-8000-000000008902') and status = 'active') = 2;
end;
$$;
rollback;
