begin;
insert into public.sbuild_projects values ('00000000-0000-4000-8000-000000009501'),('00000000-0000-4000-8000-000000009502');
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009511','QA owner','owner',true),('00000000-0000-4000-8000-000000009512','QA foreman','foreman',true),('00000000-0000-4000-8000-000000009513','QA worker','worker',true);
insert into public.sbuild_project_members values ('00000000-0000-4000-8000-000000009501','00000000-0000-4000-8000-000000009512'),('00000000-0000-4000-8000-000000009501','00000000-0000-4000-8000-000000009513');
insert into public.sbuild_zones(id,project_id,name) values ('00000000-0000-4000-8000-000000009521','00000000-0000-4000-8000-000000009501','QA zone'),('00000000-0000-4000-8000-000000009522','00000000-0000-4000-8000-000000009502','Other QA zone');
insert into sbuild_private.checklist_suggestion_sources values ('qa-source',2,'general','qa-system',true),('qa-source',1,'general','qa-system',false),('qa-ambiguous',1,'general','qa-ambiguous',true),('qa-ambiguous',2,'general','qa-ambiguous',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009511',true);
do $$
declare p uuid='00000000-0000-4000-8000-000000009501'; z uuid='00000000-0000-4000-8000-000000009521';
begin
 if public.sbuild_resolve_checklist_suggestion_source(p,z,'general','qa-system') is distinct from '{"sourceId":"qa-source","sourceVersion":2}'::jsonb then raise exception 'Exact approved source missing'; end if;
 if public.sbuild_resolve_checklist_suggestion_source(p,z,'general','qa-ambiguous') is not null or public.sbuild_resolve_checklist_suggestion_source(p,z,'painting','qa-system') is not null then raise exception 'Conflicting or wrong-scope source accepted'; end if;
 begin perform public.sbuild_resolve_checklist_suggestion_source(p,'00000000-0000-4000-8000-000000009522','general','qa-system'); raise exception 'Foreign zone accepted'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009512',true);
 if public.sbuild_resolve_checklist_suggestion_source(p,z,'general','qa-system') is distinct from '{"sourceId":"qa-source","sourceVersion":2}'::jsonb then raise exception 'Assigned foreman denied'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009513',true);
 begin perform public.sbuild_resolve_checklist_suggestion_source(p,z,'general','qa-system'); raise exception 'Worker accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update sbuild_private.checklist_suggestion_sources set enabled=false where source_id='qa-source';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009511',true);
do $$ begin
 if public.sbuild_resolve_checklist_suggestion_source('00000000-0000-4000-8000-000000009501','00000000-0000-4000-8000-000000009521','general','qa-system') is not null then raise exception 'Disabled source accepted'; end if;
end $$;
reset role;
rollback;
