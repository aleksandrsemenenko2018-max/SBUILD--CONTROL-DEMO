begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009301','Client A','client',true),
 ('00000000-0000-4000-8000-000000009302','Client B','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009301'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000009302');
insert into public.sbuild_client_report_snapshots(project_id,week_start,report) values
 ('00000000-0000-4000-8000-000000000901','2025-12-29',
  '{"project":"First","knownTotal":100,"internal":"hidden","groups":[["Room",[{"description":"Work","subtotal":100,"rate":999,"storage_path":"private"}]]]}'),
 ('00000000-0000-4000-8000-000000000902','2025-12-29','{"project":"Other","knownTotal":0}');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_set_customer_snapshot_access('00000000-0000-4000-8000-000000000901','2025-12-29',
 '00000000-0000-4000-8000-000000009301',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009301',true);
do $$ declare filtered jsonb; begin
  select report into strict filtered from public.sbuild_customer_report_snapshots('00000000-0000-4000-8000-000000000901');
  assert filtered #> '{groups,0,1,0,subtotal}' = '100'::jsonb;
  assert not (filtered ? 'internal');
  assert not ((filtered #> '{groups,0,1,0}') ?| array['rate','storage_path']);
  assert not exists (select 1 from public.sbuild_customer_report_snapshots('00000000-0000-4000-8000-000000000902'));
  begin
    perform public.sbuild_set_customer_snapshot_access('00000000-0000-4000-8000-000000000901','2025-12-29',
      '00000000-0000-4000-8000-000000009301',true);
    raise exception 'A customer could publish their own snapshot';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.sbuild_profiles set active = false where user_id = '00000000-0000-4000-8000-000000009301';
set local role authenticated;
do $$ begin
  assert not exists (select 1 from public.sbuild_customer_report_snapshots('00000000-0000-4000-8000-000000000901'));
end $$;
reset role;
update public.sbuild_profiles set active = true where user_id = '00000000-0000-4000-8000-000000009301';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009302',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_customer_report_snapshots('00000000-0000-4000-8000-000000000901'));
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_set_customer_snapshot_access('00000000-0000-4000-8000-000000000901','2025-12-29',
 '00000000-0000-4000-8000-000000009301',false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009301',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_customer_report_snapshots('00000000-0000-4000-8000-000000000901'));
end $$;
rollback;
