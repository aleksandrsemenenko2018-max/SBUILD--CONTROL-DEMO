-- Work assignment + client report snapshot fixture (owner helper and project shapes).
begin;
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009702','Foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009702'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000911');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009702',true);
do $$ begin
 begin
   perform public.sbuild_project_revocation_candidates('00000000-0000-4000-8000-000000000901');
   raise exception 'Foreman could list revocation candidates';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_revoke_project_membership(gen_random_uuid(),'00000000-0000-4000-8000-000000000901',
     '00000000-0000-4000-8000-000000000912','Unauthorized');
   raise exception 'Foreman revoked membership';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000000901';
 worker constant uuid := '00000000-0000-4000-8000-000000000912';
 op constant uuid := '00000000-0000-4000-8000-000000009703';
begin
 assert (select count(*) from public.sbuild_project_revocation_candidates(p))=2;
 assert exists(select 1 from public.sbuild_project_revocation_candidates(p)
    where member_id='00000000-0000-4000-8000-000000009702' and role='foreman');
 assert (select member_id from public.sbuild_project_revocation_candidates('00000000-0000-4000-8000-000000000902'))=worker;
 begin
   perform public.sbuild_revoke_project_membership(gen_random_uuid(),p,auth.uid(),'Self removal');
   raise exception 'Owner was revoked';
 exception when insufficient_privilege then null; end;
 assert public.sbuild_revoke_project_membership(op,p,worker,'  Assignment ended ') = op;
 assert public.sbuild_revoke_project_membership(op,p,worker,'Assignment ended') = op;
 assert (select count(*) from public.sbuild_project_membership_revocations)=1;
 begin
   perform public.sbuild_revoke_project_membership(op,'00000000-0000-4000-8000-000000000902',worker,'Assignment ended');
   raise exception 'Operation was reused on another project';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
 assert not sbuild_private.can_access_project('00000000-0000-4000-8000-000000000901');
 assert sbuild_private.can_access_project('00000000-0000-4000-8000-000000000902');
 assert not exists(select 1 from public.sbuild_project_membership_revocations);
end $$;
reset role;
do $$ begin
 assert (select active from public.sbuild_profiles where user_id='00000000-0000-4000-8000-000000000912');
end $$;
rollback;
