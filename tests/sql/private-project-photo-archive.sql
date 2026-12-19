begin;
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000009600'),('00000000-0000-4000-8000-000000009601');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009602','Author','worker',true),
 ('00000000-0000-4000-8000-000000009603','Coworker','worker',true),
 ('00000000-0000-4000-8000-000000009604','Client','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009600','00000000-0000-4000-8000-000000009602'),
 ('00000000-0000-4000-8000-000000009600','00000000-0000-4000-8000-000000009603'),
 ('00000000-0000-4000-8000-000000009600','00000000-0000-4000-8000-000000009604');
insert into public.sbuild_work_reports(id,project_id,worker_id,status) values
 ('00000000-0000-4000-8000-000000009605','00000000-0000-4000-8000-000000009600',
  '00000000-0000-4000-8000-000000009602','submitted');
insert into public.sbuild_work_photos(id,project_id,report_id,stage,storage_path,created_at)
select ('00000000-0000-4000-8000-00000000961' || n)::uuid,
 '00000000-0000-4000-8000-000000009600','00000000-0000-4000-8000-000000009605','before',
 case when n=3 then 'incorrect/project/image.jpg'
 else '00000000-0000-4000-8000-000000009600/00000000-0000-4000-8000-000000009605/00000000-0000-4000-8000-00000000962' || n || '.jpg' end,
 case when n=4 then '2026-01-10 22:00+00'::timestamptz else '2026-01-09 22:00+00'::timestamptz end
from generate_series(1,4) n;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009602',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000009600';
 first_photo record;
 second_photo record;
begin
 select * into strict first_photo from public.sbuild_private_project_photo_archive(project,'2026-01-10','2026-01-10',1);
 assert first_photo.id='00000000-0000-4000-8000-000000009612';
 select * into strict second_photo from public.sbuild_private_project_photo_archive(project,'2026-01-10','2026-01-10',1,first_photo.created_at,first_photo.id);
 assert second_photo.id='00000000-0000-4000-8000-000000009611';
 assert not exists (select 1 from public.sbuild_private_project_photo_archive(project,'2026-01-10','2026-01-10',1,second_photo.created_at,second_photo.id));
 begin
   perform public.sbuild_private_project_photo_archive('00000000-0000-4000-8000-000000009601','2026-01-10','2026-01-10');
   raise exception 'Other project archive exposed';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_private_project_photo_archive(project,'2026-01-10','2026-01-10',101);
   raise exception 'Unbounded page accepted';
 exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009603',true);
do $$ begin
 assert not exists(select 1 from public.sbuild_private_project_photo_archive('00000000-0000-4000-8000-000000009600','2026-01-10','2026-01-10'));
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009604',true);
do $$ begin
 begin
   perform public.sbuild_private_project_photo_archive('00000000-0000-4000-8000-000000009600','2026-01-10','2026-01-10');
   raise exception 'Client exposed to internal archive';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
