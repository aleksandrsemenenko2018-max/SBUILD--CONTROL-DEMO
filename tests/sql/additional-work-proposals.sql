-- Work assignments + snapshot fixtures (including seeded project zones and owner helper).
begin;
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009890','Second worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009890');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ declare
 proposal constant uuid := '00000000-0000-4000-8000-000000009891';
 open_rate constant uuid := '00000000-0000-4000-8000-000000009892';
 project constant uuid := '00000000-0000-4000-8000-000000000901';
 zone constant uuid := '00000000-0000-4000-8000-000000000922';
begin
 assert public.sbuild_propose_additional_work(proposal,project,zone,' Additional work ','m²',2.5,12345,'PLN')=proposal;
 assert public.sbuild_propose_additional_work(proposal,project,zone,'Additional work','m²',2.5,12345,'PLN')=proposal;
 assert public.sbuild_propose_additional_work(open_rate,project,zone,'Unpriced proposal','m²',1)=open_rate;
 assert exists(select 1 from public.sbuild_additional_work_history
   where id=proposal and status='proposed' and worker_rate_minor=12345 and currency='PLN');
 assert exists(select 1 from public.sbuild_additional_work_history
   where id=open_rate and status='proposed' and worker_rate_minor is null and currency is null);
 begin
   perform public.sbuild_propose_additional_work(gen_random_uuid(),project,'00000000-0000-4000-8000-000000000923',
     'Foreign zone','m²',1);
   raise exception 'Foreign zone accepted';
 exception when check_violation then null; end;
 begin
   perform public.sbuild_propose_additional_work(gen_random_uuid(),'00000000-0000-4000-8000-000000000902',
      '00000000-0000-4000-8000-000000000923','Foreign project','m²',1);
   raise exception 'Foreign project accepted';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_review_additional_work(proposal,'accepted','Self approval');
   raise exception 'Self approval accepted';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009890',true);
do $$ begin
 assert not exists(select 1 from public.sbuild_additional_work_history);
 assert not exists(select 1 from public.sbuild_additional_work_proposals);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare proposal constant uuid := '00000000-0000-4000-8000-000000009891'; begin
 assert public.sbuild_review_additional_work(proposal,'accepted','Scope verified')=proposal;
 assert public.sbuild_review_additional_work(proposal,'accepted','Scope verified')=proposal;
 assert exists(select 1 from public.sbuild_additional_work_history where id=proposal and status='accepted'
   and currency='PLN' and worker_rate_minor=12345 and quantity=2.5);
 begin
   perform public.sbuild_review_additional_work(proposal,'returned','Rewrite');
   raise exception 'Decision rewritten';
 exception when unique_violation then null; end;
end $$;
reset role;
do $$ begin
 assert not exists(select 1 from public.sbuild_work_reports
   where description in ('Additional work','Unpriced proposal'));
 assert not exists(select 1 from public.sbuild_work_assignments);
end $$;
rollback;
