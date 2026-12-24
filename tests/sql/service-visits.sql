-- Apply after work assignments and the isolated owner/project-status fixture.
begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000008701','Project foreman','foreman',true),
 ('00000000-0000-4000-8000-000000008702','Other worker','worker',true),
 ('00000000-0000-4000-8000-000000008703','Inactive specialist','worker',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000008701'),
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000008703'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000008702');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008701',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000903';
begin
  begin
    perform public.sbuild_enable_service_project(project);
    raise exception 'Foreman enabled the service category';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_schedule_service_visit(gen_random_uuid(),project,
      '00000000-0000-4000-8000-000000000912','Visit before opt-in','2027-01-10');
    raise exception 'Visit scheduled for an ordinary project';
  exception when check_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000903';
  first_enabled timestamptz;
begin
  assert public.sbuild_enable_service_project(project) = project;
  select enabled_at into strict first_enabled from public.sbuild_service_projects where project_id = project;
  assert public.sbuild_enable_service_project(project) = project;
  assert (select enabled_at from public.sbuild_service_projects where project_id = project) = first_enabled;
  assert (select count(*) from public.sbuild_service_projects) = 1;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008701',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000903';
  worker constant uuid := '00000000-0000-4000-8000-000000000912';
  visit constant uuid := '00000000-0000-4000-8000-000000008710';
  unavailable uuid;
begin
  foreach unavailable in array array[
    '00000000-0000-4000-8000-000000008702','00000000-0000-4000-8000-000000008703'
  ]::uuid[] loop
    begin
      perform public.sbuild_schedule_service_visit(visit,project,unavailable,'Unqualified visit','2027-01-10');
      raise exception 'A foreign or inactive specialist was scheduled';
    exception when check_violation then null; end;
  end loop;
  assert public.sbuild_schedule_service_visit(visit,project,worker,'  Replace fixture  ','2027-01-10') = visit;
  assert public.sbuild_schedule_service_visit(visit,project,worker,'Replace fixture','2027-01-10') = visit;
  assert (select count(*) from public.sbuild_service_visits) = 1;
  begin
    perform public.sbuild_schedule_service_visit(visit,project,worker,'Replace fixture','2027-01-11');
    raise exception 'A replay changed the scheduled date';
  exception when unique_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
declare
  visit constant uuid := '00000000-0000-4000-8000-000000008710';
begin
  assert (select title from public.sbuild_service_visits where id = visit) = 'Replace fixture';
  begin
    perform public.sbuild_close_service_visit(visit,'completed');
    raise exception 'Specialist closed their own visit without project authority';
  exception when insufficient_privilege then null; end;
  begin
    update public.sbuild_service_visits set scheduled_on = '2027-01-11' where id = visit;
    raise exception 'Direct update avoided the visit contract';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008702',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_service_visits);
  assert not exists (select 1 from public.sbuild_service_projects);
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008701',true);
do $$
declare
  visit constant uuid := '00000000-0000-4000-8000-000000008710';
  first_closed timestamptz;
begin
  assert public.sbuild_close_service_visit(visit,'completed') = visit;
  select closed_at into strict first_closed from public.sbuild_service_visits
    where id = visit and status = 'completed' and closed_by = auth.uid();
  assert public.sbuild_close_service_visit(visit,'completed') = visit;
  assert (select closed_at from public.sbuild_service_visits where id = visit) = first_closed;
  begin
    perform public.sbuild_close_service_visit(visit,'cancelled');
    raise exception 'A completed visit was reopened as cancelled';
  exception when check_violation then null; end;
end $$;

reset role;
delete from public.sbuild_project_members
  where project_id = '00000000-0000-4000-8000-000000000903'
    and user_id = '00000000-0000-4000-8000-000000000912';
do $$ begin
  assert (select status from public.sbuild_projects where id = '00000000-0000-4000-8000-000000000903') = 'completed';
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_service_visits);
end $$;

rollback;
