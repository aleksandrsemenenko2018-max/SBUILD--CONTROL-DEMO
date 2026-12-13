-- Reuse the disposable dimensional publication fixture, including the historically issued row.
begin;
insert into public.sbuild_work_reports
 (id,zone_id,project_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
values ('00000000-0000-4000-8000-000000009751','00000000-0000-4000-8000-000000009717',
  '00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000000912','owner_approved',
  '2026-01-05','Internal technician note',1,'шт',7,22);
insert into sbuild_private.client_operation_components(report_id,operation_id)
values ('00000000-0000-4000-8000-000000009751','00000000-0000-4000-8000-000000009722');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
begin
  begin
    perform public.sbuild_publish_client_operation_v2('00000000-0000-4000-8000-000000009722',
      '2026-01-01','2026-01-07',array[]::uuid[],'[]','Unauthorized work type');
    raise exception 'A worker saved a client work type';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_client_operation_work_types('00000000-0000-4000-8000-000000009701','2026-01-01','2026-01-07');
    raise exception 'A worker read owner-only publication work types';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  old_operation constant uuid := '00000000-0000-4000-8000-000000009721';
  new_operation constant uuid := '00000000-0000-4000-8000-000000009722';
  no_type_operation constant uuid := '00000000-0000-4000-8000-000000009723';
  foreign_operation constant uuid := '00000000-0000-4000-8000-000000009725';
  start_at constant date := '2026-01-01';
  end_at constant date := '2026-01-07';
begin
  assert not public.sbuild_publish_client_operation_v2(old_operation,start_at,end_at,array[]::uuid[],'[]','Do not backfill');
  begin
    perform public.sbuild_publish_client_operation_v2(new_operation,start_at,end_at,array[]::uuid[],'[]',E'First\nsecond');
    raise exception 'A multiline work type was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_publish_client_operation_v2(new_operation,start_at,end_at,
      array['00000000-0000-4000-8000-000000009752'::uuid],'[]','Failed type');
    raise exception 'An invalid charge reserved the publication and type';
  exception when check_violation then null; end;
  assert not exists (select 1 from public.sbuild_client_operation_work_types(pid,start_at,end_at) where operation_id = new_operation);

  assert public.sbuild_publish_client_operation_v2(new_operation,start_at,end_at,array[]::uuid[],'[]','  Wall finishing  ');
  assert not public.sbuild_publish_client_operation_v2(new_operation,start_at,end_at,array[]::uuid[],'[]','Replacement label');
  assert public.sbuild_publish_client_operation_v2(no_type_operation,start_at,end_at,array[]::uuid[],'[]','   ');
  assert public.sbuild_publish_client_operation_v2(foreign_operation,start_at,end_at,array[]::uuid[],'[]','Other project work');
  assert (select count(*) from public.sbuild_client_operation_work_types(pid,start_at,end_at)) = 3;
  assert (select work_type from public.sbuild_client_operation_work_types(pid,start_at,end_at)
    where operation_id = new_operation) = 'Wall finishing';
  assert (select count(*) from public.sbuild_client_operation_work_types(pid,start_at,end_at)
    where operation_id in (old_operation,no_type_operation) and work_type is null) = 2;
  assert not exists (select 1 from public.sbuild_client_operation_work_types(pid,start_at+1,end_at));
  assert not exists (select 1 from public.sbuild_client_operation_work_types(pid,start_at,end_at) item
    where item.operation_id = foreign_operation or item::text like '%Internal technician note%');
  assert (select sum(subtotal) from public.sbuild_client_operation_lines(pid,start_at,end_at)) = 6600;
end;
$$;
rollback;
