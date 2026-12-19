-- Apply after the work-assignment fixture, worker finance fixture and staged migration.
begin;
do $$
begin
  if current_database() <> 'sbuild_worker_production_finance_test' then
    raise exception 'Use the disposable worker production finance test database';
  end if;
end
$$;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000000901'), ('00000000-0000-4000-8000-000000000902');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000910', 'Owner', 'owner', true),
 ('00000000-0000-4000-8000-000000000911', 'Anna', 'worker', true),
 ('00000000-0000-4000-8000-000000000912', 'Bohdan', 'worker', false),
 ('00000000-0000-4000-8000-000000000913', 'Inactive owner', 'owner', false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000911');
with ids as (
  select '00000000-0000-4000-8000-000000000901'::uuid as project,
         '00000000-0000-4000-8000-000000000902'::uuid as other_project,
         '00000000-0000-4000-8000-000000000911'::uuid as anna,
         '00000000-0000-4000-8000-000000000912'::uuid as bohdan
)
insert into public.sbuild_work_reports
 (id,project_id,worker_id,status,work_date,quantity,unit,worker_rate,client_rate)
select gen_random_uuid(), item.*
from ids cross join lateral (
  values
   (project,anna,'owner_approved',date '2026-10-25',1.25,'м²',100.005,100000),
   (project,anna,'owner_approved',date '2026-11-05',2.00,'м²',20,100000),
   (project,anna,'owner_approved',date '2026-11-16',3.00,'шт',null,100000),
   (project,anna,'owner_approved',date '2026-11-01',1.00,'шт',0,100000),
   (project,anna,'owner_approved',date '2026-11-17',99.00,'шт',50,100000),
   (project,anna,'owner_approved',date '2026-10-24',99.00,'шт',50,100000),
   (project,anna,'returned',date '2026-11-06',99.00,'шт',50,100000),
   (project,anna,'foreman_approved',date '2026-11-06',99.00,'шт',50,100000),
   (other_project,anna,'owner_approved',date '2026-11-06',99.00,'шт',50,100000),
   (project,bohdan,'owner_approved',date '2026-11-06',3.25,'м³',null,100000)
) item;
insert into public.sbuild_weekly_payouts values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000911',
  '2026-10-26',999,'paid');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000910',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000000901';
  row_data record;
begin
  assert (select count(*) from public.sbuild_worker_production_finance(pid,'2026-10-25','2026-11-16')) = 2;
  select * into strict row_data from public.sbuild_worker_production_finance(pid,'2026-10-25','2026-11-16')
  where full_name = 'Anna';
  assert row_data.project_id = pid;
  assert row_data.worker_id = '00000000-0000-4000-8000-000000000911';
  assert row_data.report_count = 4 and row_data.missing_rate_count = 1 and row_data.known_gross = 165.01;
  assert row_data.production_by_unit @> '[{"unit":"м²","quantity":3.25},{"unit":"шт","quantity":4}]';
  assert jsonb_array_length(row_data.production_by_unit) = 2;

  select * into strict row_data from public.sbuild_worker_production_finance(pid,'2026-11-06','2026-11-06');
  assert row_data.full_name = 'Bohdan' and row_data.report_count = 1 and row_data.missing_rate_count = 1;
  assert row_data.known_gross is null;
  select * into strict row_data from public.sbuild_worker_production_finance(pid,'2026-11-01','2026-11-01');
  assert row_data.known_gross = 0 and row_data.missing_rate_count = 0;
  assert (select count(*) from public.sbuild_worker_production_finance(pid,'2026-11-18','2026-11-19')) = 0;

  begin
    perform public.sbuild_worker_production_finance(pid,'2026-11-05','2026-11-04');
    raise exception 'Accepted reversed range';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_worker_production_finance(pid,'-infinity','2026-11-04');
    raise exception 'Accepted infinite range';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_worker_production_finance('00000000-0000-4000-8000-000000000999','2026-11-04','2026-11-04');
    raise exception 'Accepted a nonexistent project';
  exception when insufficient_privilege then null;
  end;
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
begin
  perform public.sbuild_worker_production_finance('00000000-0000-4000-8000-000000000901','2026-10-25','2026-11-16');
  raise exception 'Project member read owner-only production finance';
exception when insufficient_privilege then null;
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000913',true);
do $$
begin
  perform public.sbuild_worker_production_finance('00000000-0000-4000-8000-000000000901','2026-10-25','2026-11-16');
  raise exception 'Inactive owner read production finance';
exception when insufficient_privilege then null;
end
$$;
set local role anon;
do $$
begin
  perform public.sbuild_worker_production_finance('00000000-0000-4000-8000-000000000901','2026-10-25','2026-11-16');
  raise exception 'Anonymous user read production finance';
exception when insufficient_privilege then null;
end
$$;
rollback;
