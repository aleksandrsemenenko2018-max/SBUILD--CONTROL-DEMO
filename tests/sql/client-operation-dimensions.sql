-- Use the same publication RPC and canonical line RPC as every issue cycle.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_publish_client_operation('00000000-0000-4000-8000-000000009722','2026-01-01','2026-01-07');
select public.sbuild_publish_client_operation('00000000-0000-4000-8000-000000009723','2026-01-01','2026-01-07');
select public.sbuild_publish_client_operation('00000000-0000-4000-8000-000000009724','2026-01-01','2026-01-07');
select public.sbuild_publish_client_operation('00000000-0000-4000-8000-000000009725','2026-01-01','2026-01-07');
reset role;
update public.sbuild_zones set name = 'Renamed floor' where id = '00000000-0000-4000-8000-000000009711';
update public.sbuild_zones set name = 'Renamed room' where id = '00000000-0000-4000-8000-000000009713';

set local role authenticated;
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  period_start constant date := '2026-01-01';
  period_end constant date := '2026-01-07';
begin
  assert not public.sbuild_publish_client_operation('00000000-0000-4000-8000-000000009721',period_start,period_end);
  assert not public.sbuild_publish_client_operation('00000000-0000-4000-8000-000000009722',period_start,period_end);
  assert (select count(*) from public.sbuild_client_operation_dimensions(pid,period_start,period_end)) = 4;
  assert exists (select 1 from public.sbuild_client_operation_dimensions(pid,period_start,period_end) d
    where d.operation_id = '00000000-0000-4000-8000-000000009722'
      and d.floor_id = '00000000-0000-4000-8000-000000009711' and d.floor_label = 'Floor 1'
      and d.room_id = '00000000-0000-4000-8000-000000009713' and d.room_label = 'Room 3');
  assert exists (select 1 from public.sbuild_client_operation_dimensions(pid,period_start,period_end) d
    where d.operation_id = '00000000-0000-4000-8000-000000009723'
      and d.floor_id = '00000000-0000-4000-8000-000000009712' and d.floor_label = 'Floor 2'
      and d.room_id = '00000000-0000-4000-8000-000000009714' and d.room_label = 'Room 3');
  assert (select count(*) from public.sbuild_client_operation_dimensions(pid,period_start,period_end) d
    where d.operation_id in ('00000000-0000-4000-8000-000000009721','00000000-0000-4000-8000-000000009724')
      and d.floor_id is null and d.floor_label is null and d.room_id is null and d.room_label is null) = 2;
  assert (select sum(subtotal) from public.sbuild_client_operation_lines(pid,period_start,period_end)) = 11000;
  assert not exists (select 1 from public.sbuild_client_operation_dimensions(pid,period_start+1,period_end));
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
begin
  begin
    perform public.sbuild_client_operation_dimensions('00000000-0000-4000-8000-000000009701','2026-01-01','2026-01-07');
    raise exception 'A worker read owner-scoped published operation dimensions';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
do $$
begin
  assert not exists (select 1 from sbuild_private.client_operation_dimensions
    where operation_id = '00000000-0000-4000-8000-000000009721');
end;
$$;
rollback;
