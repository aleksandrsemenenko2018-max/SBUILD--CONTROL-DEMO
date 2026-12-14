begin;
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009421','Client','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009421'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000009421');
insert into public.sbuild_client_report_snapshots(project_id,week_start,report) values
 ('00000000-0000-4000-8000-000000000901','2025-12-29',
  '{"knownTotal":100,"groups":[["Room",[{"description":"Same work","quantity":"13","unit":"m²"},{"description":"Same work","quantity":"28","unit":"m²","subtotal":100,"worker":"private"}]]]}'),
 ('00000000-0000-4000-8000-000000000902','2025-12-29','{"knownTotal":0}');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_set_customer_snapshot_access('00000000-0000-4000-8000-000000000901','2025-12-29',
 '00000000-0000-4000-8000-000000009421',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009421',true);
do $$ begin
  assert public.sbuild_request_customer_volume_recheck('00000000-0000-4000-8000-000000000901','2025-12-29',1,2);
  assert public.sbuild_request_customer_volume_recheck('00000000-0000-4000-8000-000000000901','2025-12-29',1,2);
  assert not exists(select 1 from public.sbuild_customer_volume_rechecks('00000000-0000-4000-8000-000000000901'));
  begin
    perform public.sbuild_request_customer_volume_recheck('00000000-0000-4000-8000-000000000901','2025-12-29',1,3);
    raise exception 'Missing line accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_request_customer_volume_recheck('00000000-0000-4000-8000-000000000902','2025-12-29',1,1);
    raise exception 'Unshared project accepted';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare row_data record; begin
  select * into strict row_data from public.sbuild_customer_volume_rechecks('00000000-0000-4000-8000-000000000901');
  assert row_data.line_number = 2 and row_data.source_line->>'quantity' = '28';
  assert not (row_data.source_line ?| array['subtotal','worker','customer_id']);
end $$;
select public.sbuild_set_customer_snapshot_access('00000000-0000-4000-8000-000000000901','2025-12-29',
 '00000000-0000-4000-8000-000000009421',false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009421',true);
do $$ begin
  begin
    perform public.sbuild_request_customer_volume_recheck('00000000-0000-4000-8000-000000000901','2025-12-29',1,2);
    raise exception 'Revoked grant accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.sbuild_client_report_snapshots) = 2;
end $$;
rollback;
