-- Project labels are presentation data and do not alter enforcement roles.
begin;
create table public.sbuild_project_staff_title_events (
 operation_id uuid primary key,
 project_id uuid not null references public.sbuild_projects(id),
 member_id uuid not null references public.sbuild_profiles(user_id),
 display_title text check(char_length(display_title) between 1 and 100 and display_title !~ '[[:cntrl:]]'),
 reason text not null check(char_length(reason) between 1 and 1000),
 changed_by uuid not null references public.sbuild_profiles(user_id),
 changed_at timestamptz not null default statement_timestamp(),
 revision bigint generated always as identity,
 check(member_id<>changed_by)
);
create index project_staff_title_events_latest_idx
 on public.sbuild_project_staff_title_events(project_id,member_id,revision desc);
alter table public.sbuild_project_staff_title_events enable row level security;
revoke all on public.sbuild_project_staff_title_events from public,anon,authenticated,service_role;
grant select on public.sbuild_project_staff_title_events to authenticated;
create policy project_staff_title_events_owner_read on public.sbuild_project_staff_title_events
 for select to authenticated using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));

create function public.sbuild_set_project_staff_title(
 p_operation_id uuid,p_project_id uuid,p_member_id uuid,p_title text,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 clean_title text := btrim(p_title,E' \r\n\t');
 note text := btrim(p_reason,E' \r\n\t');
 saved public.sbuild_project_staff_title_events%rowtype;
begin
 if actor is null or sbuild_private.is_owner() is distinct from true
  or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_operation_id is null or p_project_id is null or p_member_id is null or note is null
  or char_length(note) not between 1 and 1000
  or (p_title is not null and (char_length(clean_title) not between 1 and 100 or clean_title ~ '[[:cntrl:]]')) then
   raise invalid_parameter_value;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:staff-title:'||p_project_id||':'||p_member_id,0));
 select * into saved from public.sbuild_project_staff_title_events where operation_id=p_operation_id;
 if found then
   if (saved.project_id,saved.member_id,saved.display_title,saved.reason,saved.changed_by)
     is distinct from (p_project_id,p_member_id,clean_title,note,actor) then raise unique_violation; end if;
   return p_operation_id;
 end if;
 perform 1 from public.sbuild_profiles p join public.sbuild_project_members m on m.user_id=p.user_id
   where m.project_id=p_project_id and p.user_id=p_member_id
     and p.role in ('worker','brigadier','foreman','technical_director','commercial_director','accountant') for share of p,m;
 if not found then raise insufficient_privilege; end if;
 insert into public.sbuild_project_staff_title_events(operation_id,project_id,member_id,display_title,reason,changed_by)
 values(p_operation_id,p_project_id,p_member_id,clean_title,note,actor);
 return p_operation_id;
end;
$$;

create function public.sbuild_project_staff_titles(p_project_id uuid)
returns table(member_id uuid,full_name text,role text,display_title text)
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
 if actor is null or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 return query select p.user_id,p.full_name::text,p.role::text,latest.display_title
 from public.sbuild_project_members m join public.sbuild_profiles p on p.user_id=m.user_id
 left join lateral (
   select event.display_title from public.sbuild_project_staff_title_events event
   where event.project_id=m.project_id and event.member_id=m.user_id order by event.revision desc limit 1
 ) latest on true
 where m.project_id=p_project_id and p.role in ('worker','brigadier','foreman','technical_director','commercial_director','accountant')
   and (p.user_id=actor or sbuild_private.can_manage_project(p_project_id) is true)
 order by p.full_name,p.user_id;
end;
$$;
revoke execute on function public.sbuild_set_project_staff_title(uuid,uuid,uuid,text,text),
 public.sbuild_project_staff_titles(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_set_project_staff_title(uuid,uuid,uuid,text,text),
 public.sbuild_project_staff_titles(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
