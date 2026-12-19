-- Requires the base report/work-photo suite and staged zone hierarchy.
begin;
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000009640');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009641','Author','worker',true),
 ('00000000-0000-4000-8000-000000009642','Manager','foreman',true),
 ('00000000-0000-4000-8000-000000009643','Client','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009640','00000000-0000-4000-8000-000000009641'),
 ('00000000-0000-4000-8000-000000009640','00000000-0000-4000-8000-000000009642'),
 ('00000000-0000-4000-8000-000000009640','00000000-0000-4000-8000-000000009643');
insert into public.sbuild_zones(id,project_id,name,kind,parent_id) values
 ('00000000-0000-4000-8000-000000009644','00000000-0000-4000-8000-000000009640','Floor','floor',null),
 ('00000000-0000-4000-8000-000000009645','00000000-0000-4000-8000-000000009640','Room','room','00000000-0000-4000-8000-000000009644'),
 ('00000000-0000-4000-8000-000000009646','00000000-0000-4000-8000-000000009640','A','segment','00000000-0000-4000-8000-000000009645');
insert into public.sbuild_work_reports(id,zone_id,project_id,worker_id,status) values
 ('00000000-0000-4000-8000-000000009647','00000000-0000-4000-8000-000000009646','00000000-0000-4000-8000-000000009640','00000000-0000-4000-8000-000000009641','submitted');
insert into public.sbuild_work_photos(id,project_id,report_id,zone_id,stage) values
 ('00000000-0000-4000-8000-000000009648','00000000-0000-4000-8000-000000009640',
  '00000000-0000-4000-8000-000000009647','00000000-0000-4000-8000-000000009646','before');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009642',true);
insert into public.sbuild_work_assignments(project_id,zone_id,assigned_to,title,instruction_text) values
 ('00000000-0000-4000-8000-000000009640','00000000-0000-4000-8000-000000009646',
  '00000000-0000-4000-8000-000000009641','Fixture assignment','Inspect the joint');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009641',true);
do $$ declare task uuid; context record; begin
 select * into strict context from public.sbuild_private_work_photo_context('00000000-0000-4000-8000-000000009648');
 assert context.room_id='00000000-0000-4000-8000-000000009645' and context.assignment_id is null;
 select id into strict task from public.sbuild_work_assignments where title='Fixture assignment';
 insert into public.sbuild_work_assignment_acknowledgements(assignment_id) values(task);
 update public.sbuild_work_assignments set status='in_progress' where id=task;
 update public.sbuild_work_assignments set status='submitted',report_id='00000000-0000-4000-8000-000000009647'
 where id=task;
 select * into strict context from public.sbuild_private_work_photo_context('00000000-0000-4000-8000-000000009648');
 assert context.assignment_id=task and context.assignment_title='Fixture assignment';
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009643',true);
do $$ begin
 assert not exists (select 1 from public.sbuild_private_work_photo_context('00000000-0000-4000-8000-000000009648'));
end $$;
rollback;
