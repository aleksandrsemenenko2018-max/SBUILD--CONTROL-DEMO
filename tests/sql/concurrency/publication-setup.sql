-- Load through run-isolated.sh before starting publication clients.
begin;
do $$ begin
  if current_database() <> 'sbuild_client_operations_test'
    or to_regclass('sbuild_private.client_operation_publications') is null then
    raise exception 'Use the dedicated disposable client operation database';
  end if;
end $$;

insert into public.sbuild_projects (id, name, status) values
 ('00000000-0000-4000-8000-000000008501', 'Concurrent wall project', 'active');
insert into public.sbuild_zones (id, project_id, name) values
 ('00000000-0000-4000-8000-000000008502','00000000-0000-4000-8000-000000008501','Wall A1');
insert into public.sbuild_profiles (user_id, full_name, role, active) values
 ('00000000-0000-4000-8000-000000008503','Second owner','owner',true),
 ('00000000-0000-4000-8000-000000008504','Project accountant','worker',true),
 ('00000000-0000-4000-8000-000000008505','Second installer','worker',true);
insert into public.sbuild_project_members (project_id, user_id) values
 ('00000000-0000-4000-8000-000000008501','00000000-0000-4000-8000-000000008504');
insert into sbuild_private.payroll_project_access (project_id, user_id, duty) values
 ('00000000-0000-4000-8000-000000008501','00000000-0000-4000-8000-000000008504','accountant');

insert into public.sbuild_work_reports
  (id, zone_id, project_id, worker_id, status, work_date, description, quantity, unit, worker_rate, client_rate)
values
 ('00000000-0000-4000-8000-000000008521','00000000-0000-4000-8000-000000008502',
  '00000000-0000-4000-8000-000000008501','00000000-0000-4000-8000-000000000912',
  'owner_approved','2025-12-29','First wall part',72,'m²',70,125),
 ('00000000-0000-4000-8000-000000008522','00000000-0000-4000-8000-000000008502',
  '00000000-0000-4000-8000-000000008501','00000000-0000-4000-8000-000000008505',
  'owner_approved','2026-01-09','Second wall part',28,'m²',90,125);

create table sbuild_private.publication_fixture_attempts (
  client_id integer primary key,
  period_start date not null,
  period_end date not null,
  accepted boolean not null
);
grant insert on sbuild_private.publication_fixture_attempts to authenticated;

-- The test-only pause holds the winning unique index entry uncommitted while peers reach the insert.
create function sbuild_private.pause_publication_fixture()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_sleep(1);
  return new;
end $$;
create trigger pause_publication_fixture after insert on sbuild_private.client_operation_publications
for each row when (new.operation_id = '00000000-0000-4000-8000-000000008530'::uuid)
execute function sbuild_private.pause_publication_fixture();

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_enable_client_operations('00000000-0000-4000-8000-000000008501','2025-12-29');
select public.sbuild_close_client_operation(
  '00000000-0000-4000-8000-000000008530','00000000-0000-4000-8000-000000008501',
  '00000000-0000-4000-8000-000000008502','Concurrent wall finishing',100,'m²',
  array['00000000-0000-4000-8000-000000008521','00000000-0000-4000-8000-000000008522']::uuid[]
);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008504',true);
select public.sbuild_review_client_operation('00000000-0000-4000-8000-000000008530');
commit;
