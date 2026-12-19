-- Use work-assignment + client snapshot fixtures.
begin;
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009861','Second worker','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009861');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000000901';
 worker constant uuid := '00000000-0000-4000-8000-000000000912';
 op constant uuid := '00000000-0000-4000-8000-000000009862';
begin
 assert public.sbuild_set_project_staff_title(op,p,worker,'  Site director  ','Display label')=op;
 assert public.sbuild_set_project_staff_title(op,p,worker,'Site director','Display label')=op;
 assert (select count(*) from public.sbuild_project_staff_title_events)=1;
 assert (select count(*) from public.sbuild_project_staff_titles(p))=2;
 assert (select display_title from public.sbuild_project_staff_titles('00000000-0000-4000-8000-000000000902')) is null;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ declare p constant uuid := '00000000-0000-4000-8000-000000000901'; t record; begin
 select * into strict t from public.sbuild_project_staff_titles(p);
 assert t.role='worker' and t.display_title='Site director';
 assert not sbuild_private.can_manage_project(p);
 begin
   perform public.sbuild_set_project_staff_title(gen_random_uuid(),p,auth.uid(),'Owner','Self escalation');
   raise exception 'Worker edited own role label';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009861',true);
do $$ begin
 assert (select display_title from public.sbuild_project_staff_titles('00000000-0000-4000-8000-000000000901')) is null;
 begin
   perform public.sbuild_project_staff_titles('00000000-0000-4000-8000-000000000902');
   raise exception 'Foreign title roster exposed';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_set_project_staff_title(gen_random_uuid(),'00000000-0000-4000-8000-000000000901',
 '00000000-0000-4000-8000-000000000912',null,'Reset display label');
do $$ begin
 assert (select display_title from public.sbuild_project_staff_titles('00000000-0000-4000-8000-000000000901')
   where member_id='00000000-0000-4000-8000-000000000912') is null;
 assert (select count(*) from public.sbuild_project_staff_title_events)=2;
end $$;
rollback;
