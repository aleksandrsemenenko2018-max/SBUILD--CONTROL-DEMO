-- Targeted addendum only: does not alter posted report or accounting.
begin;
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ declare
 proposal constant uuid := '00000000-0000-4000-8000-000000009751';
 approved constant uuid := '00000000-0000-4000-8000-000000000931';
 invalid numeric;
begin
 foreach invalid in array array[-1,1.235,1.1234,'NaN'::numeric,100000000000] loop
   begin
     perform public.sbuild_propose_work_report_quantity_correction(gen_random_uuid(),approved,invalid,'Міра');
     raise exception 'Invalid replacement accepted: %',invalid;
   exception when check_violation then null;
   end;
 end loop;
 assert public.sbuild_propose_work_report_quantity_correction(proposal,approved,0,'Міра')=proposal;
 assert public.sbuild_propose_work_report_quantity_correction(proposal,approved,0,'Міра')=proposal;
 begin
   perform public.sbuild_propose_work_report_quantity_correction(proposal,approved,2,'Міра');
   raise exception 'Changed retry accepted';
 exception when unique_violation then null; end;
 begin
   perform public.sbuild_review_work_report_quantity_correction(proposal,'accepted','Self approval');
   raise exception 'Author decided own addendum';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare proposal constant uuid := '00000000-0000-4000-8000-000000009751'; begin
 assert public.sbuild_review_work_report_quantity_correction(proposal,'accepted','Verified')=proposal;
 assert public.sbuild_review_work_report_quantity_correction(proposal,'accepted','Verified')=proposal;
 assert exists(select 1 from public.sbuild_work_report_quantity_correction_history
   where id=proposal and status='accepted' and original_quantity=1.235 and replacement_quantity=0 and source_unit<>'');
 begin
   perform public.sbuild_review_work_report_quantity_correction(proposal,'returned','Rewrite');
   raise exception 'Accepted decision rewritten';
 exception when unique_violation then null; end;
end $$;
reset role;
do $$ begin
 assert exists(select 1 from public.sbuild_work_reports where id='00000000-0000-4000-8000-000000000931'
   and description='Approved work' and status='owner_approved' and quantity=1.235 and worker_rate=999999 and client_rate=1);
end $$;
rollback;
