-- Rollback-only coverage for the existing assignment database and typed zone migration.
begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000009601'),('00000000-0000-4000-8000-000000009602');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009610','Director','owner',true),
 ('00000000-0000-4000-8000-000000009611','Worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009601','00000000-0000-4000-8000-000000009611');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009610',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009601';
  other_pid constant uuid := '00000000-0000-4000-8000-000000009602';
  floor_id uuid;
  room_id uuid;
  other_room_id uuid;
  segment_a uuid;
  segment_b uuid;
  other_segment uuid;
  unused_segment uuid;
  child_id uuid;
  assignment_id uuid;
begin
  insert into public.sbuild_zones(project_id,name,kind) values (pid,'Floor 1','floor') returning id into floor_id;
  insert into public.sbuild_zones(project_id,parent_id,name,kind) values (pid,floor_id,'Room 1','room') returning id into room_id;
  insert into public.sbuild_zones(project_id,parent_id,name,kind)
    select pid,room_id,item.letter,'segment' from unnest(array['A','B','C','D','E','F','G']) item(letter);
  assert (select array_agg(name order by name) from public.sbuild_zones where parent_id = room_id) = array['A','B','C','D','E','F','G'];
  select id into strict segment_a from public.sbuild_zones where parent_id = room_id and name = 'A';
  select id into strict segment_b from public.sbuild_zones where parent_id = room_id and name = 'B';
  insert into public.sbuild_zones(project_id,parent_id,name,kind) values
    (pid,segment_a,' a1 ','subsegment'),(pid,segment_a,'A2','subsegment'),(pid,segment_a,'A3','subsegment');
  assert (select array_agg(name order by name) from public.sbuild_zones where parent_id = segment_a) = array['A1','A2','A3'];

  insert into public.sbuild_zones(project_id,parent_id,name,kind) values (pid,segment_b,'B1','subsegment') returning id into child_id;
  insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title)
    values (pid,child_id,'00000000-0000-4000-8000-000000009611','Work on B1') returning id into assignment_id;
  update public.sbuild_zones set name = 'b2' where id = child_id;
  assert exists (select 1 from public.sbuild_work_assignments task join public.sbuild_zones zone on zone.id = task.zone_id
    where task.id = assignment_id and zone.id = child_id and zone.name = 'B2' and zone.parent_id = segment_b);

  begin
    insert into public.sbuild_zones(project_id,parent_id,name,kind) values (pid,segment_a,'a1','subsegment');
    raise exception 'Duplicate normalized subsegment was accepted';
  exception when unique_violation then null; end;
  begin
    insert into public.sbuild_zones(project_id,parent_id,name,kind) values (pid,segment_a,'A4','subsegment');
    raise exception 'Unsupported subsegment suffix was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.sbuild_zones(project_id,parent_id,name,kind) values (pid,segment_a,'B1','subsegment');
    raise exception 'Wrong parent letter was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.sbuild_zones(project_id,parent_id,name,kind) values (pid,room_id,'A1','subsegment');
    raise exception 'Subsegment directly under a room was accepted';
  exception when check_violation then null; end;
  begin
    update public.sbuild_zones set parent_id = segment_a,name = 'A1' where id = child_id;
    raise exception 'An existing subsegment changed its path';
  exception when check_violation then null; end;
  insert into public.sbuild_zones(project_id,name,kind) values (other_pid,'Floor 1','floor') returning id into floor_id;
  insert into public.sbuild_zones(project_id,parent_id,name,kind) values (other_pid,floor_id,'Room 1','room') returning id into other_room_id;
  insert into public.sbuild_zones(project_id,parent_id,name,kind) values (other_pid,other_room_id,'A','segment') returning id into other_segment;
  insert into public.sbuild_zones(project_id,parent_id,name,kind) values (other_pid,other_segment,'A1','subsegment');
  insert into public.sbuild_zones(project_id,parent_id,name,kind) values (other_pid,other_room_id,'B','segment') returning id into unused_segment;
  update public.sbuild_zones set name = 'G' where id = unused_segment;
  assert exists (select 1 from public.sbuild_zones where id = unused_segment and name = 'G');
  begin
    update public.sbuild_zones set name = 'C' where id = other_segment;
    raise exception 'A parent was renamed while children used its original letter';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.sbuild_zones(project_id,parent_id,name,kind) values (pid,other_segment,'A2','subsegment');
    raise exception 'Subsegment attached to another project’s segment';
  exception when check_violation then null; end;
end;
$$;
rollback;
