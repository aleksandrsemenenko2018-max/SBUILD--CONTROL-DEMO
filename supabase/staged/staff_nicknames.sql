-- Application nicknames are opt-in, exact and never enumerable by clients.
begin;
create table sbuild_private.staff_nicknames (
 user_id uuid primary key references public.sbuild_profiles(user_id) on delete cascade,
 nickname text not null unique check(nickname ~ '^[a-z0-9_]{3,24}$')
);
alter table sbuild_private.staff_nicknames enable row level security;
revoke all on sbuild_private.staff_nicknames from public,anon,authenticated,service_role;
create function public.sbuild_set_my_staff_nickname(p_nickname text) returns text
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); nick text := lower(btrim(ltrim(btrim(p_nickname),'@'))); stored text;
begin
 perform 1 from public.sbuild_profiles p where p.user_id=actor and p.active and p.role='worker' for update;
 if not found then raise insufficient_privilege; end if;
 if p_nickname is null or nick !~ '^[a-z0-9_]{3,24}$' then raise invalid_parameter_value; end if;
 insert into sbuild_private.staff_nicknames(user_id,nickname) values(actor,nick) on conflict(user_id) do nothing;
 select nickname into strict stored from sbuild_private.staff_nicknames where user_id=actor;
 if stored<>nick then raise check_violation using message='Нік уже встановлено'; end if;
 return stored;
end $$;
create function public.sbuild_match_project_staff_nickname(p_project_id uuid,p_nickname text)
returns table(member_id uuid,full_name text,nickname text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 return query select p.user_id,p.full_name,n.nickname from sbuild_private.staff_nicknames n
 join public.sbuild_profiles p on p.user_id=n.user_id
 where p.active and p.role='worker' and char_length(p_nickname)<=25
   and n.nickname=lower(btrim(ltrim(btrim(p_nickname),'@')))
   and not exists (select 1 from public.sbuild_project_membership_revocations v
        where v.project_id=p_project_id and v.member_id=p.user_id);
end $$;
create function public.sbuild_add_project_staff_by_nickname(p_project_id uuid,p_nickname text,p_confirm_member uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare member uuid;
begin
 if auth.uid() is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_confirm_member is null or not exists(select 1 from public.sbuild_projects where id=p_project_id) then
     raise invalid_parameter_value;
 end if;
 -- Same profile lock as a membership revocation; revoked access is never silently restored.
 perform 1 from public.sbuild_profiles where user_id=p_confirm_member for update;
 select m.member_id into member from public.sbuild_match_project_staff_nickname(p_project_id,p_nickname) m;
 if member is distinct from p_confirm_member then
   raise check_violation using message='Працівник змінився або недоступний. Перевірте нік знову';
 end if;
 insert into public.sbuild_project_members(project_id,user_id) values(p_project_id,member) on conflict do nothing;
 return member;
end $$;
revoke execute on function public.sbuild_set_my_staff_nickname(text),
 public.sbuild_match_project_staff_nickname(uuid,text),public.sbuild_add_project_staff_by_nickname(uuid,text,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_set_my_staff_nickname(text),
 public.sbuild_match_project_staff_nickname(uuid,text),public.sbuild_add_project_staff_by_nickname(uuid,text,uuid)
 to authenticated;
notify pgrst,'reload schema';
commit;
