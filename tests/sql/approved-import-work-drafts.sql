-- Same fixture family as approved-import-work-link, no finished items in this transaction.
begin;
insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000004851','QA owner','owner',true),
 ('00000000-0000-4000-8000-000000004852','QA worker','worker',true);
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000004853'),('00000000-0000-4000-8000-000000004854');
insert into public.sbuild_zones(id,project_id,name) values
 ('00000000-0000-4000-8000-000000004855','00000000-0000-4000-8000-000000004853','QA zone 1'),
 ('00000000-0000-4000-8000-000000004856','00000000-0000-4000-8000-000000004854','QA other project'),
 ('00000000-0000-4000-8000-000000004857','00000000-0000-4000-8000-000000004853','QA zone 2');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004851',true);
do $qa$ declare
 p constant uuid := '00000000-0000-4000-8000-000000004853';
 d constant uuid := '00000000-0000-4000-8000-000000004858';
 z constant uuid := '00000000-0000-4000-8000-000000004855';
 id uuid;
begin
 perform public.sbuild_save_estimate_import(p,d,gen_random_uuid(),0,'QA own import version',
  '[{"label":"Монтаж","kind":"work","quantity":7.5,"unit":"м²"},{"label":"Суміш","kind":"material","quantity":5,"unit":"кг"}]'::jsonb);
 begin
  perform public.sbuild_draft_approved_import_work(p,d,1,1,z);
  raise exception 'Unapproved import row drafted';
 exception when check_violation then null; end;
 perform public.sbuild_approve_estimate_import_version(gen_random_uuid(),p,d,1);
 begin
  perform public.sbuild_draft_approved_import_work(p,d,1,1,'00000000-0000-4000-8000-000000004856');
  raise exception 'Foreign zone was accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.sbuild_draft_approved_import_work(p,d,1,2,z);
  raise exception 'Material row was accepted as work';
 exception when check_violation then null; end;
 id:=public.sbuild_draft_approved_import_work(p,d,1,1,z);
 assert public.sbuild_draft_approved_import_work(p,d,1,1,z)=id;
 begin
  perform public.sbuild_draft_approved_import_work(p,d,1,1,'00000000-0000-4000-8000-000000004857');
  raise exception 'Retry moved the draft';
 exception when check_violation then null; end;
end $qa$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004852',true);
do $qa$ begin
 begin
  perform public.sbuild_draft_approved_import_work('00000000-0000-4000-8000-000000004853',
    '00000000-0000-4000-8000-000000004858',1,1,'00000000-0000-4000-8000-000000004855');
  raise exception 'Non-owner received an id';
 exception when insufficient_privilege then null; end;
end $qa$;
reset role;
do $qa$ begin
 assert (select count(*) from public.sbuild_estimate_items where project_id='00000000-0000-4000-8000-000000004853')=1;
 assert exists(select 1 from public.sbuild_estimate_items where project_id='00000000-0000-4000-8000-000000004853'
  and zone_id='00000000-0000-4000-8000-000000004855' and unit='м²' and quantity=7.5 and status='draft'
  and description='Монтаж' and worker_rate is null and client_rate is null and catalog_id is null);
end $qa$;
rollback;
