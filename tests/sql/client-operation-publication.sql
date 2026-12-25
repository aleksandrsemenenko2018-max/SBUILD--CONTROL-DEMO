-- Apply after the payroll and legacy client snapshot migrations in a disposable database.
begin;
-- Only the synthetic fixture in this transaction. Financial closure needs a priced row.
update public.sbuild_work_reports set client_rate=2,description='Price supplied'
 where id='00000000-0000-4000-8000-000000000932';

insert into public.sbuild_projects (id, name, status) values
 ('00000000-0000-4000-8000-000000000904', 'Opt-in wall project', 'active');
insert into public.sbuild_zones (id, project_id, name, parent_id) values
 ('00000000-0000-4000-8000-000000000925', '00000000-0000-4000-8000-000000000904', 'Floor 1', null),
 ('00000000-0000-4000-8000-000000000924', '00000000-0000-4000-8000-000000000904', 'Wall A1', '00000000-0000-4000-8000-000000000925');
insert into public.sbuild_profiles (user_id, full_name, role, active) values
 ('00000000-0000-4000-8000-000000000914', 'Project accountant', 'worker', true),
 ('00000000-0000-4000-8000-000000000915', 'Second worker', 'worker', true);
insert into public.sbuild_project_members (project_id, user_id) values
 ('00000000-0000-4000-8000-000000000904', '00000000-0000-4000-8000-000000000914');
insert into sbuild_private.payroll_project_access (project_id, user_id, duty) values
 ('00000000-0000-4000-8000-000000000904', '00000000-0000-4000-8000-000000000914', 'accountant');
insert into public.sbuild_work_reports
 (id, zone_id, project_id, worker_id, status, work_date, description, quantity, unit, worker_rate, client_rate)
values
 ('00000000-0000-4000-8000-000000000941', '00000000-0000-4000-8000-000000000924', '00000000-0000-4000-8000-000000000904', '00000000-0000-4000-8000-000000000912', 'owner_approved', '2026-01-01', 'Wall part 1', 72, 'm²', 70, 125),
 ('00000000-0000-4000-8000-000000000942', '00000000-0000-4000-8000-000000000924', '00000000-0000-4000-8000-000000000904', '00000000-0000-4000-8000-000000000915', 'foreman_approved', '2026-01-02', 'Wall part 2', 28, 'm²', 90, 125);

insert into public.sbuild_work_photos (report_id,project_id,stage,storage_path)
values ('00000000-0000-4000-8000-000000000942','00000000-0000-4000-8000-000000000904',
  'after','00000000-0000-4000-8000-000000000904/00000000-0000-4000-8000-000000000942/wall.png');

set local role service_role;
select public.sbuild_capture_client_report_week('2025-12-22', '00000000-0000-4000-8000-000000000904');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000911', true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000904';
  zone constant uuid := '00000000-0000-4000-8000-000000000924';
  operation constant uuid := gen_random_uuid();
  first_part constant uuid := '00000000-0000-4000-8000-000000000941';
  second_part constant uuid := '00000000-0000-4000-8000-000000000942';
begin
  perform set_config('client_operations.test_operation', operation::text, true);
  begin
    perform public.sbuild_enable_client_operations(project, '2025-12-22');
    raise exception 'Cutover repeated an existing published week';
  exception when check_violation then null;
  end;
  perform public.sbuild_enable_client_operations(project, '2025-12-29');
  assert public.sbuild_client_operation_cutover(project) = '2025-12-29';
  assert (select count(*) from public.sbuild_client_report_snapshots where project_id = project) = 1;
  begin
    perform public.sbuild_close_client_operation(operation, project, zone, 'Wall finishing', 100, 'm²', array[first_part]);
    raise exception 'Incomplete 72 m² was closed as 100 m²';
  exception when check_violation then null;
  end;
  begin
    perform public.sbuild_close_client_operation(operation, project, zone, 'Wall finishing', 100, 'm²', array[first_part,second_part]);
    raise exception 'Operation closed without final technical approval for both parts';
  exception when check_violation then null;
  end;
end;
$$;

set local role service_role;
do $$ begin
  assert public.sbuild_capture_client_report_week('2025-12-29', '00000000-0000-4000-8000-000000000904') = 0;
  assert public.sbuild_capture_client_report_week('2026-01-05', '00000000-0000-4000-8000-000000000904') = 0;
  assert public.sbuild_capture_client_report_week('2025-12-29', '00000000-0000-4000-8000-000000000901') = 1;
end $$;

reset role;
update public.sbuild_work_reports set status = 'owner_approved'
where id = '00000000-0000-4000-8000-000000000942';

set local role authenticated;
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000904';
  zone constant uuid := '00000000-0000-4000-8000-000000000924';
  operation constant uuid := current_setting('client_operations.test_operation')::uuid;
  parts constant uuid[] := array['00000000-0000-4000-8000-000000000941','00000000-0000-4000-8000-000000000942']::uuid[];
  today constant date := timezone('Europe/Kyiv', statement_timestamp())::date;
begin
  perform public.sbuild_close_client_operation(operation, project, zone, 'Wall finishing', 100, 'm²', parts);
  begin
    perform public.sbuild_close_client_operation(gen_random_uuid(), project, zone, 'Duplicate operation', 100, 'm²', parts);
    raise exception 'The same components were closed twice';
  exception when unique_violation then null;
  end;
  begin
    perform public.sbuild_review_client_operation(operation);
    raise exception 'Owner cleared own operation for finance';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_publish_client_operation(operation, today-6, today);
    raise exception 'Operation was published before finance review';
  exception when check_violation then null;
  end;
  assert not exists (select 1 from public.sbuild_client_operation_lines(project, today-6, today));
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000912', true);
do $$ begin
  begin
    perform public.sbuild_review_client_operation(current_setting('client_operations.test_operation')::uuid);
    raise exception 'An ordinary worker cleared the operation';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000914', true);
do $$ begin
  assert (select quantity from public.sbuild_client_operations_for_review(
    '00000000-0000-4000-8000-000000000904') where reviewed_at is null) = 100;
  begin
    perform public.sbuild_client_operations_for_review('00000000-0000-4000-8000-000000000901');
    raise exception 'Accountant reviewed another project';
  exception when insufficient_privilege then null;
  end;
end $$;
select public.sbuild_review_client_operation(current_setting('client_operations.test_operation')::uuid);
-- Thursday and Friday work is financially cleared on the following Tuesday.
reset role;
update sbuild_private.client_operations set reviewed_at = '2026-01-06 10:00:00+02'
where id = current_setting('client_operations.test_operation')::uuid and reviewed_at is not null;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000911', true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000904';
  operation constant uuid := current_setting('client_operations.test_operation')::uuid;
  period_start constant date := '2026-01-01';
  period_end constant date := '2026-01-06';
  line record;
begin
  begin
    perform public.sbuild_publish_client_operation(operation, period_start, period_end-1);
    raise exception 'The period ending Monday included a report cleared on Tuesday';
  exception when check_violation then null;
  end;
  assert public.sbuild_publish_client_operation(operation, period_start, period_end);
  assert not public.sbuild_publish_client_operation(operation, period_start, period_end);
  assert not public.sbuild_publish_client_operation(operation, period_start+2, period_end);
  select * into strict line from public.sbuild_client_operation_lines(project, period_start, period_end);
  assert line.operation_id = operation and line.description = 'Wall finishing';
  assert line.quantity = 100 and line.unit = 'm²' and line.subtotal = 1250000;
  assert (select row(h.project_name, h.zone_label) = row('Opt-in wall project'::text, 'Floor 1 / Wall A1'::text)
    from public.sbuild_client_operation_headings(project, period_start, period_end) h where h.operation_id = operation);
  assert not exists (select 1 from public.sbuild_client_operation_headings(project, period_start+2, period_end));
  assert not exists (select 1 from public.sbuild_client_operation_lines(project, period_start+2, period_end));
  assert (select count(*) from public.sbuild_client_operation_photos(project,period_start,period_end)
    where operation_id=operation and report_id='00000000-0000-4000-8000-000000000942')=1;
  assert not exists (select 1 from public.sbuild_client_operation_photos(project,period_start+2,period_end));
end;
$$;

select json_build_object(
  'start', date '2026-01-01',
  'end', date '2026-01-06',
  'lines', coalesce(json_agg(lines), '[]'::json)
) as publication_fixture
from public.sbuild_client_operation_lines(
  '00000000-0000-4000-8000-000000000904',
  '2026-01-01', '2026-01-06'
) lines
\gset
\echo SBUILD_PUBLICATION_FIXTURE :publication_fixture

reset role;
do $$ begin
  begin
    update public.sbuild_work_reports set quantity = 85 where id = '00000000-0000-4000-8000-000000000941';
    raise exception 'A closed operation component changed';
  exception when check_violation then null;
  end;
  assert (select quantity from public.sbuild_work_reports where id = '00000000-0000-4000-8000-000000000941') = 72;
end $$;

-- These extra rows isolate the behavior of headings at publication from the closing workflow above.
update public.sbuild_projects set name = 'Renamed project' where id = '00000000-0000-4000-8000-000000000904';
update public.sbuild_zones set name = 'Renamed floor' where id = '00000000-0000-4000-8000-000000000925';
insert into sbuild_private.client_operations
 (id, project_id, zone_id, label, quantity, unit, subtotal, closed_by, reviewed_by, reviewed_at)
select id, '00000000-0000-4000-8000-000000000904', '00000000-0000-4000-8000-000000000924',
  'Headings fixture', 1, 'm²', 100, '00000000-0000-4000-8000-000000000911',
  '00000000-0000-4000-8000-000000000914', '2026-01-06 10:00:00+02'
from (values ('00000000-0000-4000-8000-000000000951'::uuid),
  ('00000000-0000-4000-8000-000000000952'::uuid), ('00000000-0000-4000-8000-000000000953'::uuid),
  ('00000000-0000-4000-8000-000000000954'::uuid)) as ids(id);

-- Represent a publication inserted before the snapshot trigger was installed.
alter table sbuild_private.client_operation_publications disable trigger capture_client_operation_headings;
insert into sbuild_private.client_operation_publications (operation_id, period_start, period_end, published_by)
values ('00000000-0000-4000-8000-000000000953', '2026-01-04',
  '2026-01-06', '00000000-0000-4000-8000-000000000911');
alter table sbuild_private.client_operation_publications enable trigger capture_client_operation_headings;

set local role authenticated;
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000904';
  original constant uuid := current_setting('client_operations.test_operation')::uuid;
  same_period constant uuid := '00000000-0000-4000-8000-000000000951';
  different_period constant uuid := '00000000-0000-4000-8000-000000000952';
  try_legacy_period constant uuid := '00000000-0000-4000-8000-000000000954';
  period_start constant date := '2026-01-01';
  period_end constant date := '2026-01-06';
begin
  assert public.sbuild_publish_client_operation(same_period, period_start, period_end);
  assert public.sbuild_publish_client_operation(different_period, period_start+2, period_end);
  assert (select count(*) from public.sbuild_client_operation_headings(project, period_start, period_end)
    where project_name = 'Opt-in wall project') = 2;
  assert (select zone_label from public.sbuild_client_operation_headings(project, period_start, period_end)
    where operation_id = original) = 'Floor 1 / Wall A1';
  assert (select zone_label from public.sbuild_client_operation_headings(project, period_start, period_end)
    where operation_id = same_period) = 'Renamed floor / Wall A1';
  assert (select project_name from public.sbuild_client_operation_headings(project, period_start+2, period_end)
    where operation_id = different_period) = 'Renamed project';
  begin
    perform public.sbuild_client_operation_headings(project, period_start+3, period_end);
    raise exception 'Historical publication silently acquired current headings';
  exception when check_violation then null;
  end;
  begin
    perform public.sbuild_publish_client_operation(try_legacy_period, period_start+3, period_end);
    raise exception 'A new publication silently joined an unsnapshotted period';
  exception when check_violation then null;
  end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000914', true);
  begin
    perform public.sbuild_client_operation_headings(project, period_start, period_end);
    raise exception 'A non-owner read client publication headings';
  exception when insufficient_privilege then null;
  end;
end
$$;

rollback;
