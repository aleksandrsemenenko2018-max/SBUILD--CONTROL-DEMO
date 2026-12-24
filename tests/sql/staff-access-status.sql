-- Disposable work assignment + client snapshot fixtures.
begin;
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009981','Peer owner','owner',true),
 ('00000000-0000-4000-8000-000000009983','Pending staff','worker',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009981'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009983');
-- Model an owner restricted from the second project in isolation.
create or replace function sbuild_private.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.sbuild_profiles p where p.user_id=(select auth.uid()) and p.active
  and ((p.role='owner' and (pid::text is distinct from current_setting('test.staff.denied',true)))
   or exists(select 1 from public.sbuild_project_members m where m.project_id=pid and m.user_id=p.user_id)))
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare
 staff constant uuid := '00000000-0000-4000-8000-000000000912';
 project constant uuid := '00000000-0000-4000-8000-000000000901';
 op constant uuid := '00000000-0000-4000-8000-000000009982';
 denied_owner uuid;
begin
 perform set_config('test.staff.denied','00000000-0000-4000-8000-000000000902',true);
 assert not exists(select 1 from public.sbuild_staff_access_roster(project));
 begin
   perform public.sbuild_set_staff_active(op,staff,false,'Scope missing');
   raise exception 'Partial project scope allowed global suspension';
 exception when insufficient_privilege then null; end;
 perform set_config('test.staff.denied','',true);
 foreach denied_owner in array array[auth.uid(),'00000000-0000-4000-8000-000000009981'::uuid] loop
   begin
     perform public.sbuild_set_staff_active(gen_random_uuid(),denied_owner,false,'Forbidden owner');
     raise exception 'An owner was suspended';
   exception when insufficient_privilege then null; end;
 end loop;
 assert public.sbuild_set_staff_active(op,staff,false,'Temporary suspension')=op;
 assert public.sbuild_set_staff_active(op,staff,false,'Temporary suspension')=op;
 assert (select count(*) from public.sbuild_staff_access_events)=1;
 assert not (select active from public.sbuild_staff_access_roster(project));
 assert not exists(select 1 from public.sbuild_staff_access_roster(project)
   where member_id='00000000-0000-4000-8000-000000009983');
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
 assert not sbuild_private.can_access_project('00000000-0000-4000-8000-000000000901');
 assert not sbuild_private.can_access_project('00000000-0000-4000-8000-000000000902');
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_set_staff_active(gen_random_uuid(),'00000000-0000-4000-8000-000000000912',true,'Suspension lifted');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
 assert sbuild_private.can_access_project('00000000-0000-4000-8000-000000000901');
 assert sbuild_private.can_access_project('00000000-0000-4000-8000-000000000902');
end $$;
reset role;
do $$ begin
 assert (select count(*) from public.sbuild_project_members where user_id='00000000-0000-4000-8000-000000000912')=2;
 assert (select role from public.sbuild_profiles where user_id='00000000-0000-4000-8000-000000000912')='worker';
end $$;
rollback;
