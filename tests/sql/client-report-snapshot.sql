begin;
do $$
begin
  if sbuild_private.last_completed_client_report_week('2027-01-03 22:10:00+00', 'Europe/Kyiv') <> date '2026-12-28'
    or sbuild_private.last_completed_client_report_week('2027-01-03 22:10:00+00', 'UTC') <> date '2026-12-21'
    or sbuild_private.last_completed_client_report_week('2026-06-28 21:10:00+00', 'Europe/Kyiv') <> date '2026-06-22'
    or sbuild_private.last_completed_client_report_week('2026-06-28 21:10:00+00', 'UTC') <> date '2026-06-15'
  then raise exception 'Wrong ISO week for the supplied time zone'; end if;
end;
$$;

set local role service_role;
do $$
begin
  if public.sbuild_capture_client_report_week('2025-12-29') <> 1 then
    raise exception 'Only the complete project may be captured';
  end if;
end $$;
reset role;
do $$ begin
  assert not exists(select from public.sbuild_client_report_snapshots where project_id='00000000-0000-4000-8000-000000000901');
end $$;
-- Only the synthetic fixture in this transaction. Financial closure needs a priced row.
update public.sbuild_work_reports set client_rate=2,description='Price supplied'
 where id='00000000-0000-4000-8000-000000000932';
set local role service_role;
do $$ begin
  if public.sbuild_capture_client_report_week('2025-12-29') <> 1 then
    raise exception 'Active projects were not captured';
  end if;
  if public.sbuild_capture_client_report_week('2025-12-29') <> 0 then
    raise exception 'A retry inserted duplicate snapshots';
  end if;

  begin
    perform public.sbuild_capture_client_report_week('2025-12-30');
    raise exception 'Tuesday accepted as an ISO week start';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_capture_client_report_week(date_trunc('week', now())::date + 14);
    raise exception 'Future week accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_capture_client_report_week(null, null, 'PST');
    raise exception 'Unsupported time zone accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform 1 from public.sbuild_client_report_snapshots;
    raise exception 'Service RPC role can read raw snapshots directly';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
update public.sbuild_work_reports set description = 'Updated after capture'
where id = '00000000-0000-4000-8000-000000000931';
set local role service_role;
do $$
begin
  if public.sbuild_capture_client_report_week('2025-12-29') <> 0 then
    raise exception 'Retry replaced an immutable snapshot';
  end if;
  if public.sbuild_capture_client_report_week('2025-12-29', '00000000-0000-4000-8000-000000000903') <> 1 then
    raise exception 'Explicit backfill of a closed project failed';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000911', true);
do $$
declare
  captured jsonb;
begin
  if (select count(*) from public.sbuild_client_report_snapshots) <> 3 then
    raise exception 'Active owner cannot read snapshots';
  end if;
  select report into strict captured from public.sbuild_client_report_snapshots
  where project_id = '00000000-0000-4000-8000-000000000901';
  if captured <> '{
    "project":"Main project",
    "period":{"start":"2025-12-29","end":"2026-01-04"},
    "groups":[
      ["Floor 1 / Room A", [{"date":"2025-12-29","description":"Approved work","quantity":"1.235","unit":"m²","subtotal":124}]],
      ["Без зони", [{"date":"2026-01-04","description":"Price supplied","quantity":"2","unit":"m²","subtotal":400}]]
    ],
    "knownTotal":524,
    "unpricedCount":0
  }'::jsonb then raise exception 'Projection, period, immutable values or totals differ'; end if;
  if not exists (
    select 1 from public.sbuild_client_report_snapshots
    where project_id = '00000000-0000-4000-8000-000000000903'
      and report->'groups' = '[]'::jsonb and report->>'knownTotal' = '0'
  ) then raise exception 'A project with no approved work must have an empty snapshot'; end if;
  begin
    perform public.sbuild_capture_client_report_week('2025-12-29');
    raise exception 'Owner can call the service-only generator';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.sbuild_client_report_snapshots set report = '{}'::jsonb;
    raise exception 'Owner can update an existing snapshot';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000912', true);
do $$ begin
  if exists (select 1 from public.sbuild_client_report_snapshots) then
    raise exception 'Worker can read owner snapshots';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000913', true);
do $$ begin
  if exists (select 1 from public.sbuild_client_report_snapshots) then
    raise exception 'Inactive owner can read snapshots';
  end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform 1 from public.sbuild_client_report_snapshots;
    raise exception 'Anonymous role can read snapshots';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- Two approved pieces can share a zone and description without collapsing a customer line.
-- This exercises fixed ISO-week capture. It does not model operational or finance closure.
begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000000904', 'Wall completion example', 'active');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000914', 'Second worker', 'worker', true);
insert into public.sbuild_zones (id, project_id, name, parent_id) values
 ('00000000-0000-4000-8000-000000000924', '00000000-0000-4000-8000-000000000904', 'Wall A1', null);
insert into public.sbuild_work_reports values
 ('00000000-0000-4000-8000-000000000941', '00000000-0000-4000-8000-000000000924', '00000000-0000-4000-8000-000000000904', '00000000-0000-4000-8000-000000000912', 'owner_approved', '2025-12-29', 'Wall finishing', 72, 'm²', 70, 125),
 ('00000000-0000-4000-8000-000000000942', '00000000-0000-4000-8000-000000000924', '00000000-0000-4000-8000-000000000904', '00000000-0000-4000-8000-000000000914', 'owner_approved', '2026-01-04', 'Wall finishing', 28, 'm²', 90, 125),
 ('00000000-0000-4000-8000-000000000943', '00000000-0000-4000-8000-000000000924', '00000000-0000-4000-8000-000000000904', '00000000-0000-4000-8000-000000000914', 'owner_approved', '2026-01-05', 'Wall finishing', 15, 'm²', 90, 125);

set local role service_role;
do $$
declare
  wall_project constant uuid := '00000000-0000-4000-8000-000000000904';
begin
  assert public.sbuild_capture_client_report_week('2025-12-29', wall_project) = 1;
  assert public.sbuild_capture_client_report_week('2025-12-29', wall_project) = 0;
  begin
    perform public.sbuild_capture_client_report_week('2025-12-30', wall_project);
    raise exception 'A start date overlapping the existing ISO week was accepted';
  exception when invalid_parameter_value then null;
  end;
  assert public.sbuild_capture_client_report_week('2026-01-05', wall_project) = 1;
  assert public.sbuild_capture_client_report_week('2026-01-05', wall_project) = 0;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000911', true);
do $$
declare
  wall_project constant uuid := '00000000-0000-4000-8000-000000000904';
  first_week jsonb;
  second_week jsonb;
begin
  assert (select count(*) from public.sbuild_client_report_snapshots where project_id = wall_project) = 2;
  select report into strict first_week from public.sbuild_client_report_snapshots
  where project_id = wall_project and week_start = '2025-12-29';
  select report into strict second_week from public.sbuild_client_report_snapshots
  where project_id = wall_project and week_start = '2026-01-05';
  assert first_week->'groups' = '[
    ["Wall A1", [
      {"date":"2025-12-29","description":"Wall finishing","quantity":"72","unit":"m²","subtotal":900000},
      {"date":"2026-01-04","description":"Wall finishing","quantity":"28","unit":"m²","subtotal":350000}
    ]]
  ]'::jsonb;
  assert first_week->>'knownTotal' = '1250000';
  assert second_week->'groups' = '[
    ["Wall A1", [
      {"date":"2026-01-05","description":"Wall finishing","quantity":"15","unit":"m²","subtotal":187500}
    ]]
  ]'::jsonb;
  assert second_week->>'knownTotal' = '187500';
end;
$$;
rollback;
