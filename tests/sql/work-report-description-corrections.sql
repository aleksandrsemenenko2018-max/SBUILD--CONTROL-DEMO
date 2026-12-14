-- Run with the isolated client snapshot fixture (full report shape and owner helper).
begin;
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ declare
 proposal constant uuid := '00000000-0000-4000-8000-000000009750';
 approved constant uuid := '00000000-0000-4000-8000-000000000931';
begin
 assert public.sbuild_propose_work_report_description_correction(proposal,approved,'Corrected description','Typo')=proposal;
 assert public.sbuild_propose_work_report_description_correction(proposal,approved,'Corrected description','Typo')=proposal;
 begin
   perform public.sbuild_propose_work_report_description_correction(gen_random_uuid(),
     '00000000-0000-4000-8000-000000000933','Correction too early','Typo');
   raise exception 'Unapproved report accepted';
 exception when check_violation then null; end;
 begin
   perform public.sbuild_review_work_report_description_correction(proposal,'accepted','Self approval');
   raise exception 'Author decided own correction';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare proposal constant uuid := '00000000-0000-4000-8000-000000009750'; begin
 assert public.sbuild_review_work_report_description_correction(proposal,'accepted','Verified')=proposal;
 assert public.sbuild_review_work_report_description_correction(proposal,'accepted','Verified')=proposal;
 assert exists(select 1 from public.sbuild_work_report_description_correction_history
   where id=proposal and status='accepted' and original_description='Approved work' and replacement_description='Corrected description');
 begin
   perform public.sbuild_review_work_report_description_correction(proposal,'returned','Rewrite');
   raise exception 'Accepted decision rewritten';
 exception when unique_violation then null; end;
end $$;
reset role;
do $$ begin
 assert exists(select 1 from public.sbuild_work_reports where id='00000000-0000-4000-8000-000000000931'
   and description='Approved work' and status='owner_approved' and quantity=1.235 and worker_rate=999999 and client_rate=1);
end $$;
rollback;
