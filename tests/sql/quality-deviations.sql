begin;
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000009671');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009672','Author','worker',true),
 ('00000000-0000-4000-8000-000000009673','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009674','Owner','owner',true),
 ('00000000-0000-4000-8000-000000009675','Coworker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009671','00000000-0000-4000-8000-000000009672'),
 ('00000000-0000-4000-8000-000000009671','00000000-0000-4000-8000-000000009673'),
 ('00000000-0000-4000-8000-000000009671','00000000-0000-4000-8000-000000009675');
insert into public.sbuild_work_reports(id,project_id,worker_id,status) values
 ('00000000-0000-4000-8000-000000009676','00000000-0000-4000-8000-000000009671',
  '00000000-0000-4000-8000-000000009672','submitted');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009672',true);
insert into public.sbuild_quality_checklists(id,project_id,report_id,items,status,created_by) values
 ('00000000-0000-4000-8000-000000009677','00000000-0000-4000-8000-000000009671',
 '00000000-0000-4000-8000-000000009676','[{"text":"Check","done":true}]','submitted',auth.uid());
select public.sbuild_propose_quality_deviation('00000000-0000-4000-8000-000000009678','00000000-0000-4000-8000-000000009677','Different layer');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009673',true);
do $$ declare own_id constant uuid := '00000000-0000-4000-8000-000000009679'; begin
  perform public.sbuild_propose_quality_deviation(own_id,'00000000-0000-4000-8000-000000009677','Alternative method');
  begin
    perform public.sbuild_review_quality_deviation(own_id,'approved','Self approval');
    raise exception 'Manager approved own deviation';
  exception when insufficient_privilege then null; end;
  perform public.sbuild_review_quality_deviation('00000000-0000-4000-8000-000000009678','returned','Need evidence');
  perform public.sbuild_review_quality_deviation('00000000-0000-4000-8000-000000009678','returned','Need evidence');
  update public.sbuild_quality_checklists set status='approved' where id='00000000-0000-4000-8000-000000009677';
  assert (select count(*) from public.sbuild_quality_deviation_history where status='returned')=1;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009674',true);
do $$ begin
  perform public.sbuild_review_quality_deviation('00000000-0000-4000-8000-000000009679','approved','Independent decision');
  assert (select count(*) from public.sbuild_quality_deviation_history where status='approved')=1;
  begin
    perform public.sbuild_review_quality_deviation('00000000-0000-4000-8000-000000009679','returned','Rewrite');
    raise exception 'Existing disposition rewritten';
  exception when unique_violation then null; end;
  assert (select status from public.sbuild_quality_checklists where id='00000000-0000-4000-8000-000000009677')='approved';
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009675',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_quality_deviation_history);
end $$;
rollback;
