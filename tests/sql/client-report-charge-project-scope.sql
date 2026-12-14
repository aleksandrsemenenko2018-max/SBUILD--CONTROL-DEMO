-- Use the isolated client snapshot and charges fixtures. Simulates project-scoped owners.
begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009991','Other scoped owner','owner',true);
create or replace function sbuild_private.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.sbuild_profiles p where p.user_id=(select auth.uid()) and p.active and
   ((p.user_id='00000000-0000-4000-8000-000000000911' and pid='00000000-0000-4000-8000-000000000901')
    or (p.user_id='00000000-0000-4000-8000-000000009991' and pid='00000000-0000-4000-8000-000000000902')))
$$;

insert into public.sbuild_client_report_snapshots(project_id,week_start,report) values
 ('00000000-0000-4000-8000-000000000901','2026-11-23','{"project":"Scoped A","knownTotal":100}'),
 ('00000000-0000-4000-8000-000000000902','2026-11-23','{"project":"Scoped B","knownTotal":200}');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009991',true);
insert into public.sbuild_client_report_charges(id,project_id,charge_date,kind,description,amount_cents)
 values('00000000-0000-4000-8000-000000009992','00000000-0000-4000-8000-000000000902','2026-01-01','other','Other project',200);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare own constant uuid := '00000000-0000-4000-8000-000000009993'; stamp timestamptz; begin
 assert not exists(select 1 from public.sbuild_client_report_charges);
 assert (select array_agg(report->>'project') from public.sbuild_client_report_snapshots)=array['Scoped A'];
 begin
  insert into public.sbuild_client_report_charges(id,project_id,charge_date,kind,description,amount_cents)
   values(gen_random_uuid(),'00000000-0000-4000-8000-000000000902','2026-01-01','other','Forbidden',100);
  raise exception 'Owner created a charge in a foreign project';
 exception when insufficient_privilege then null; end;
 perform public.sbuild_revoke_client_report_charge('00000000-0000-4000-8000-000000009992');
 insert into public.sbuild_client_report_charges(id,project_id,charge_date,kind,description,amount_cents)
   values(own,'00000000-0000-4000-8000-000000000901','2026-01-01','other','Own project',100);
 assert (select count(*) from public.sbuild_client_report_charges)=1;
 perform public.sbuild_revoke_client_report_charge(own);
 select revoked_at into strict stamp from public.sbuild_client_report_charges where id=own;
 assert stamp is not null;
 perform public.sbuild_revoke_client_report_charge(own);
 assert exists(select 1 from public.sbuild_client_report_charges where id=own and revoked_at=stamp and revoked_by=auth.uid());
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009991',true);
do $$ begin
 assert (select array_agg(report->>'project') from public.sbuild_client_report_snapshots)=array['Scoped B'];
 assert (select count(*) from public.sbuild_client_report_charges)=1;
 assert exists(select 1 from public.sbuild_client_report_charges
  where id='00000000-0000-4000-8000-000000009992' and revoked_at is null);
end $$;
rollback;
