begin;
insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000004891','QA Promo Owner','owner',true),
 ('00000000-0000-4000-8000-000000004892','QA Promo Worker','worker',true);
insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000004893');
insert into public.sbuild_zones(id,project_id,name) values
 ('00000000-0000-4000-8000-000000004894','00000000-0000-4000-8000-000000004893','QA zone');
insert into public.sbuild_work_catalog(id,title,unit,worker_rate,client_rate,approved_by,approved_at) values
 ('00000000-0000-4000-8000-000000004895','Verified fit','м²',555,999,'00000000-0000-4000-8000-000000004891',now()),
 ('00000000-0000-4000-8000-000000004896','Wrong unit','кг',0,0,'00000000-0000-4000-8000-000000004891',now()),
 ('00000000-0000-4000-8000-000000004897','Not yet approved','м²',0,0,null,null);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004891',true);
do $$ declare
 p constant uuid:='00000000-0000-4000-8000-000000004893';
 imp constant uuid:='00000000-0000-4000-8000-000000004898';
 good constant uuid:='00000000-0000-4000-8000-000000004895';
 bad uuid;
 id uuid;
 data jsonb;
begin
 perform public.sbuild_save_estimate_import(p,imp,gen_random_uuid(),0,'QA promotion',
   '[{"label":"Wall finish","kind":"work","quantity":3.5,"unit":"м²"}]'::jsonb);
 perform public.sbuild_approve_estimate_import_version(gen_random_uuid(),p,imp,1);
 id:=public.sbuild_draft_approved_import_work(p,imp,1,1,'00000000-0000-4000-8000-000000004894');
 data:=public.sbuild_read_import_work_draft(p,imp,1,1);
 assert data->>'id'=id::text and jsonb_array_length(data->'candidates')=1;
 assert data#>>'{candidates,0,id}'=good::text;
 assert not ((data#>'{candidates,0}') ? 'worker_rate');
 foreach bad in array array['00000000-0000-4000-8000-000000004896'::uuid,'00000000-0000-4000-8000-000000004897'::uuid] loop
  begin
   perform public.sbuild_promote_import_work_draft(p,imp,1,1,bad,'Not eligible');
   raise exception 'Unsupported catalogue was approved';
  exception when check_violation then null; end;
 end loop;
 assert public.sbuild_promote_import_work_draft(p,imp,1,1,good,'Verified no price')=id;
 assert public.sbuild_promote_import_work_draft(p,imp,1,1,good,'Verified no price')=id;
 begin
  perform public.sbuild_promote_import_work_draft(p,imp,1,1,good,'Changed reason');
  raise exception 'Approved operation was overwritten';
 exception when unique_violation then null; end;
 assert public.sbuild_review_approved_import_work_link(p,imp,1)#>>'{rows,0,candidates,0,id}'=id::text;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004892',true);
do $$ begin
 begin
  perform public.sbuild_read_import_work_draft('00000000-0000-4000-8000-000000004893','00000000-0000-4000-8000-000000004898',1,1);
  raise exception 'A worker read the owner approval route';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 assert exists(select 1 from public.sbuild_estimate_items
   where project_id='00000000-0000-4000-8000-000000004893' and status='approved' and quantity=3.5
   and catalog_id='00000000-0000-4000-8000-000000004895' and worker_rate is null and client_rate is null);
end $$;
rollback;
