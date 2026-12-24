-- Reversible staff suspension. Existing project memberships and role values remain intact.
begin;
create table public.sbuild_staff_access_events (
 operation_id uuid primary key,
 member_id uuid not null references public.sbuild_profiles(user_id),
 previous_active boolean not null,
 active boolean not null,
 reason text not null check(char_length(reason) between 1 and 1000),
 changed_by uuid not null references public.sbuild_profiles(user_id),
 changed_at timestamptz not null default statement_timestamp(),
 check(previous_active<>active and member_id<>changed_by)
);
create index staff_access_events_member_idx on public.sbuild_staff_access_events(member_id,changed_at);
alter table public.sbuild_staff_access_events enable row level security;
revoke all on public.sbuild_staff_access_events from public,anon,authenticated,service_role;
grant select on public.sbuild_staff_access_events to authenticated;
create function sbuild_private.can_manage_staff_access(target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select (select auth.uid()) is not null and sbuild_private.is_owner() is true and exists (
   select 1 from public.sbuild_profiles p where p.user_id=target
     and p.role in ('worker','brigadier','foreman','technical_director','commercial_director','accountant')
 ) and exists(select 1 from public.sbuild_project_members m where m.user_id=target)
 and not exists(select 1 from public.sbuild_project_members m where m.user_id=target
   and sbuild_private.can_access_project(m.project_id) is distinct from true)
$$;
revoke execute on function sbuild_private.can_manage_staff_access(uuid) from public,anon,authenticated,service_role;
grant execute on function sbuild_private.can_manage_staff_access(uuid) to authenticated;
create policy staff_access_events_scope on public.sbuild_staff_access_events for select to authenticated
 using (sbuild_private.can_manage_staff_access(member_id));

create function public.sbuild_staff_access_roster(p_project_id uuid)
returns table(member_id uuid,full_name text,role text,active boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 return query select p.user_id,p.full_name::text,p.role::text,p.active
 from public.sbuild_project_members m join public.sbuild_profiles p on p.user_id=m.user_id
 where m.project_id=p_project_id and sbuild_private.can_manage_staff_access(p.user_id)
   and (p.active or exists(select 1 from public.sbuild_staff_access_events e where e.member_id=p.user_id and not e.active))
 order by p.full_name,p.user_id;
end;
$$;
create function public.sbuild_set_staff_active(p_operation_id uuid,p_member_id uuid,p_active boolean,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 note text := btrim(p_reason,E' \t\r\n');
 prior boolean;
 saved public.sbuild_staff_access_events%rowtype;
begin
 if actor is null or actor=p_member_id or sbuild_private.can_manage_staff_access(p_member_id) is distinct from true
   then raise insufficient_privilege; end if;
 if p_operation_id is null or p_active is null or note is null or char_length(note) not between 1 and 1000 then
   raise invalid_parameter_value;
 end if;
 -- The profile row lock also coordinates concurrent membership inserts using the baseline foreign key.
 select p.active into prior from public.sbuild_profiles p where p.user_id=p_member_id for update;
 if not found or sbuild_private.can_manage_staff_access(p_member_id) is distinct from true then raise insufficient_privilege; end if;
 select * into saved from public.sbuild_staff_access_events where operation_id=p_operation_id;
 if found then
   if (saved.member_id,saved.active,saved.reason,saved.changed_by) is distinct from (p_member_id,p_active,note,actor)
     then raise unique_violation; end if;
   return p_operation_id;
 end if;
 if prior is not distinct from p_active then raise check_violation using message='Staff account already has this state'; end if;
 if p_active and not exists(select 1 from public.sbuild_staff_access_events e where e.member_id=p_member_id and not e.active) then
   raise check_violation using message='Only a previously suspended account can be restored here';
 end if;
 insert into public.sbuild_staff_access_events(operation_id,member_id,previous_active,active,reason,changed_by)
 values(p_operation_id,p_member_id,prior,p_active,note,actor);
 update public.sbuild_profiles set active=p_active where user_id=p_member_id;
 return p_operation_id;
end;
$$;
revoke execute on function public.sbuild_staff_access_roster(uuid),public.sbuild_set_staff_active(uuid,uuid,boolean,text)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_staff_access_roster(uuid),public.sbuild_set_staff_active(uuid,uuid,boolean,text)
 to authenticated;
notify pgrst,'reload schema';
commit;
