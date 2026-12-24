-- Use work-assignments + client snapshot fixtures.
begin;
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009995','Client','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009995');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000000901';
 item constant uuid := '00000000-0000-4000-8000-000000009996';
 op constant uuid := '00000000-0000-4000-8000-000000009997';
begin
 assert public.sbuild_save_project_guidance(op,project,item,0,'plaster','Reference','Read first','https://example.invalid/ref')=1;
 assert public.sbuild_save_project_guidance(op,project,item,0,'plaster','Reference','Read first','https://example.invalid/ref')=1;
 assert public.sbuild_save_project_guidance(gen_random_uuid(),project,item,1,'plaster','Updated','New edition',
   'https://example.invalid/ref?edition=2','Apply to the specified substrate')=2;
 assert (select count(*) from public.sbuild_project_guidance_revisions)=2;
 begin
   perform public.sbuild_save_project_guidance(gen_random_uuid(),project,item,1,'plaster','Stale','Text','https://example.invalid/ref');
   raise exception 'Stale revision accepted';
 exception when serialization_failure then null; end;
 begin
   perform public.sbuild_save_project_guidance(gen_random_uuid(),project,item,2,'plaster','Invalid','Text','http://example.invalid/ref');
   raise exception 'Non-HTTPS source accepted';
 exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
 assert (select version from public.sbuild_project_guidance('00000000-0000-4000-8000-000000000901'))=2;
 assert not exists(select 1 from public.sbuild_project_guidance_revisions);
 assert not exists(select 1 from public.sbuild_project_guidance('00000000-0000-4000-8000-000000000902'));
 begin
   perform public.sbuild_save_project_guidance(gen_random_uuid(),'00000000-0000-4000-8000-000000000901',gen_random_uuid(),
     0,'plaster','Forbidden','Text','https://example.invalid/ref');
   raise exception 'Worker edited guidance';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009995',true);
do $$ begin
 assert not exists(select 1 from public.sbuild_project_guidance('00000000-0000-4000-8000-000000000901'));
end $$;
rollback;
