-- Run in the isolated photo-evidence fixture before installing payroll columns.
begin;
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000009561');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009562','Author','worker',true),
 ('00000000-0000-4000-8000-000000009563','Coworker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009561','00000000-0000-4000-8000-000000009562'),
 ('00000000-0000-4000-8000-000000009561','00000000-0000-4000-8000-000000009563');
insert into public.sbuild_work_reports(id,project_id,worker_id,status) values
 ('00000000-0000-4000-8000-000000009564','00000000-0000-4000-8000-000000009561',
  '00000000-0000-4000-8000-000000009562','submitted'),
 ('00000000-0000-4000-8000-000000009565','00000000-0000-4000-8000-000000009561',
  '00000000-0000-4000-8000-000000009562','submitted');
update public.sbuild_work_photo_requirements set hidden_work=true
 where report_id='00000000-0000-4000-8000-000000009564';

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009562',true);
do $$ declare reminder record; begin
  select * into strict reminder from public.sbuild_my_hidden_photo_reminders('00000000-0000-4000-8000-000000009561');
  assert reminder.report_id='00000000-0000-4000-8000-000000009564' and reminder.reminder_code='hidden_photo_required';
  assert (select count(*) from public.sbuild_my_hidden_photo_reminders('00000000-0000-4000-8000-000000009561'))=1;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009563',true);
do $$ begin
  assert not exists(select 1 from public.sbuild_my_hidden_photo_reminders('00000000-0000-4000-8000-000000009561'));
end $$;
reset role;
insert into public.sbuild_work_photos(project_id,report_id,stage) values
 ('00000000-0000-4000-8000-000000009561','00000000-0000-4000-8000-000000009564','hidden_before_close');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009562',true);
do $$ begin
  assert not exists(select 1 from public.sbuild_my_hidden_photo_reminders('00000000-0000-4000-8000-000000009561'));
end $$;
rollback;
