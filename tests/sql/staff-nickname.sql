begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000020011',true);
do $$ begin
 assert public.sbuild_set_my_staff_nickname('@Build_one')='build_one';
 begin
   perform public.sbuild_match_project_staff_nickname('00000000-0000-4000-8000-000000020001','build_one');
   raise exception 'Worker could search private nicknames';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000020012',true);
do $$ begin
 begin
   perform public.sbuild_set_my_staff_nickname('@Build_ONE');
   raise exception 'Case-insensitive duplicate was accepted';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000020010',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000020001';
 worker constant uuid := '00000000-0000-4000-8000-000000020011';
 wrong constant uuid := '00000000-0000-4000-8000-000000020012';
begin
 assert (select member_id from public.sbuild_match_project_staff_nickname(project,'@BUILD_ONE'))=worker;
 assert not exists(select 1 from public.sbuild_match_project_staff_nickname(project,'build'));
 begin
   perform public.sbuild_add_project_staff_by_nickname(project,'build_one',wrong);
   raise exception 'A different staff account was attached';
 exception when check_violation then null; end;
 assert public.sbuild_add_project_staff_by_nickname(project,'build_one',worker)=worker;
 assert public.sbuild_add_project_staff_by_nickname(project,'build_one',worker)=worker;
 perform public.sbuild_revoke_project_membership(gen_random_uuid(),project,worker,'Completed transfer');
 assert not exists(select 1 from public.sbuild_match_project_staff_nickname(project,'build_one'));
 begin
   perform public.sbuild_add_project_staff_by_nickname(project,'build_one',worker);
   raise exception 'A revoked membership was silently restored';
 exception when check_violation then null; end;
end $$;
reset role;
do $membership$ begin assert not exists(select 1 from public.sbuild_project_members); end $membership$;
rollback;
