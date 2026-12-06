-- The live concurrency fixture is separate from production and other disposable suites.
begin;
do $$
begin
  if current_database() <> 'sbuild_work_estimate_test'
    or to_regclass('sbuild_private.work_estimate_guards') is null then
    raise exception 'Use the dedicated disposable estimate test database';
  end if;
end
$$;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000008001'),('00000000-0000-4000-8000-000000008002');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000008010','Director','owner',true),
 ('00000000-0000-4000-8000-000000008011','Worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000008001','00000000-0000-4000-8000-000000008011');
insert into public.sbuild_estimate_items(id,project_id,description,unit,quantity,status) values
 ('00000000-0000-4000-8000-000000008101','00000000-0000-4000-8000-000000008001','Same label','м²',100,'fixture'),
 ('00000000-0000-4000-8000-000000008102','00000000-0000-4000-8000-000000008001','Same label','м²',100,'fixture'),
 ('00000000-0000-4000-8000-000000008103','00000000-0000-4000-8000-000000008002','Other site','м²',100,'fixture');
create table sbuild_private.estimate_fixture_attempts (outcome text not null);
grant insert on sbuild_private.estimate_fixture_attempts to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008010',true);
select public.sbuild_set_work_approval_route('00000000-0000-4000-8000-000000008001','direct','Fixture route');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008011',true);
do $$
begin
  assert (select count(*) from public.sbuild_list_report_estimate_items('00000000-0000-4000-8000-000000008001',null)) = 2;
  assert not exists (select 1 from public.sbuild_list_report_estimate_items('00000000-0000-4000-8000-000000008002',null));
  begin
    insert into public.sbuild_work_reports (id,project_id,worker_id,status,unit,quantity,estimate_item_id)
    values ('00000000-0000-4000-8000-000000008099','00000000-0000-4000-8000-000000008001',
      auth.uid(),'submitted','шт',1,'00000000-0000-4000-8000-000000008101');
    raise exception 'Mismatched unit link accepted';
  exception when check_violation then null; end;
end
$$;
insert into public.sbuild_work_reports (id,project_id,worker_id,status,unit,quantity,estimate_item_id)
select id,'00000000-0000-4000-8000-000000008001',auth.uid(),'submitted','м²',quantity,
  '00000000-0000-4000-8000-000000008101'
from (values ('00000000-0000-4000-8000-000000008201'::uuid,92),
             ('00000000-0000-4000-8000-000000008202'::uuid,12)) seeded(id,quantity);
-- Distinct submitted reports compete for the same final eight units.
insert into public.sbuild_work_reports (id,project_id,worker_id,status,unit,quantity,estimate_item_id)
select md5('estimate-report-' || i)::uuid,'00000000-0000-4000-8000-000000008001',auth.uid(),'submitted','м²',8,
  '00000000-0000-4000-8000-000000008101'
from generate_series(1,8) i;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008010',true);
select public.sbuild_finalize_work_report('00000000-0000-4000-8000-000000008201');
do $$
begin
  begin
    perform public.sbuild_finalize_work_report('00000000-0000-4000-8000-000000008202');
    raise exception 'Twelve units fit a remainder of eight';
  exception when check_violation then null; end;
  begin
    update public.sbuild_work_reports set estimate_item_id = '00000000-0000-4000-8000-000000008102'
    where id = '00000000-0000-4000-8000-000000008202';
    raise exception 'A duplicate display name allowed reassignment';
  exception when check_violation then null; end;
end
$$;
commit;
