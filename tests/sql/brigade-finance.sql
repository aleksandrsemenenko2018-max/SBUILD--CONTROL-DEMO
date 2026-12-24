begin;
insert into public.sbuild_projects (id) values
 ('00000000-0000-4000-8000-000000005851'),('00000000-0000-4000-8000-000000005852');
insert into public.sbuild_profiles (user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000005860','Owner','owner',true),
 ('00000000-0000-4000-8000-000000005861','Lead','brigadier',true),
 ('00000000-0000-4000-8000-000000005862','Member','worker',true),
 ('00000000-0000-4000-8000-000000005863','Inactive','owner',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000005851','00000000-0000-4000-8000-000000005861'),
 ('00000000-0000-4000-8000-000000005851','00000000-0000-4000-8000-000000005862');
insert into public.sbuild_work_reports (id,project_id,worker_id,status,work_date,quantity,worker_rate,unit)
select gen_random_uuid(), project.id,'00000000-0000-4000-8000-000000005861',
 'owner_approved', week.day,2.5,40,'м²'
from public.sbuild_projects project cross join (values ('2025-06-09'::date),('2025-06-16'::date)) week(day)
where project.id in ('00000000-0000-4000-8000-000000005851','00000000-0000-4000-8000-000000005852');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000005860',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000005851';
  lead constant uuid := '00000000-0000-4000-8000-000000005861';
  worker constant uuid := '00000000-0000-4000-8000-000000005862';
  tid uuid;
  row_data record;
begin
  tid := public.sbuild_create_brigade_team(pid,lead,'Analytics brigade',array[worker]);
  perform public.sbuild_save_brigade_percentage(tid,'2025-06-09',jsonb_build_object(lead,6000,worker,4000),true);
  perform public.sbuild_save_brigade_pay_split(tid,'2025-06-16',jsonb_build_object(lead,5000,worker,5000),false);
  assert (select count(*) from public.sbuild_brigade_finance(pid,'2025-06-09','2025-06-16')) = 2;
  select * into strict row_data from public.sbuild_brigade_finance(pid,'2025-06-09','2025-06-09');
  assert row_data.approved_kopecks = 10000 and row_data.pending_kopecks is null;
  assert row_data.allocations = jsonb_build_object(lead,6000,worker,4000);
  assert row_data.production_totals = '[{"unit":"м²","quantity":2.5}]';
  assert row_data.production_allocations->(worker::text) = '[{"unit":"м²","quantity":1}]';
  select * into strict row_data from public.sbuild_brigade_finance(pid,'2025-06-16','2025-06-16');
  assert row_data.pending_kopecks = 10000 and row_data.approved_kopecks is null;
  assert row_data.production_totals is null and row_data.production_allocations is null;
  assert not exists (select 1 from public.sbuild_brigade_finance(pid,'2025-06-23','2025-06-23'));
  assert not exists (select 1 from public.sbuild_brigade_finance('00000000-0000-4000-8000-000000005852','2025-06-09','2025-06-16'));
  begin
    perform public.sbuild_brigade_finance(pid,'2025-06-10','2025-06-16');
    raise exception 'Accepted a non-Monday week';
  exception when invalid_parameter_value then null; end;
end
$$;
do $$
declare
  actor uuid;
begin
  foreach actor in array array[
    '00000000-0000-4000-8000-000000005861'::uuid,'00000000-0000-4000-8000-000000005862'::uuid,
    '00000000-0000-4000-8000-000000005863'::uuid
  ] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    begin
      perform public.sbuild_brigade_finance('00000000-0000-4000-8000-000000005851','2025-06-09','2025-06-16');
      raise exception 'Unauthorized brigade analytics access';
    exception when insufficient_privilege then null; end;
  end loop;
end
$$;
rollback;
