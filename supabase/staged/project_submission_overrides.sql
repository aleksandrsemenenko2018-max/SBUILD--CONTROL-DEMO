-- Additive deny-only control. Existing permission and workflow rules still apply.
begin;
create table public.sbuild_project_submission_overrides (
 operation_id uuid primary key,
 project_id uuid not null references public.sbuild_projects(id),
 member_id uuid not null references public.sbuild_profiles(user_id),
 capability text not null check(capability in ('material_request','project_issue')),
 blocked boolean not null,
 reason text not null check(char_length(reason) between 1 and 1000),
 changed_by uuid not null references public.sbuild_profiles(user_id),
 changed_at timestamptz not null default statement_timestamp(),
 revision bigint generated always as identity,
 check(member_id<>changed_by)
);
create index project_submission_overrides_latest_idx
 on public.sbuild_project_submission_overrides(project_id,member_id,capability,revision desc);
alter table public.sbuild_project_submission_overrides enable row level security;
revoke all on public.sbuild_project_submission_overrides from public,anon,authenticated,service_role;
grant select on public.sbuild_project_submission_overrides to authenticated;
create policy project_submission_overrides_owner_read on public.sbuild_project_submission_overrides
 for select to authenticated using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));

create function public.sbuild_set_project_submission_block(
 p_operation_id uuid,p_project_id uuid,p_member_id uuid,p_capability text,p_blocked boolean,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 note text := btrim(p_reason,E' \r\n\t');
 saved public.sbuild_project_submission_overrides%rowtype;
begin
 if actor is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_operation_id is null or p_project_id is null or p_member_id is null or p_capability is null or p_capability not in ('material_request','project_issue') or p_blocked is null
   or note is null or char_length(note) not between 1 and 1000 then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:project-submission:'||p_project_id||':'||p_member_id||':'||p_capability,0));
 select * into saved from public.sbuild_project_submission_overrides where operation_id=p_operation_id;
 if found then
   if (saved.project_id,saved.member_id,saved.capability,saved.blocked,saved.reason,saved.changed_by)
      is distinct from (p_project_id,p_member_id,p_capability,p_blocked,note,actor) then raise unique_violation; end if;
   return p_operation_id;
 end if;
 perform 1 from public.sbuild_profiles p join public.sbuild_project_members m on m.user_id=p.user_id
   where m.project_id=p_project_id and p.user_id=p_member_id and p.active and p.role='worker' for share of p,m;
 if not found or actor=p_member_id then raise insufficient_privilege; end if;
 insert into public.sbuild_project_submission_overrides(operation_id,project_id,member_id,capability,blocked,reason,changed_by)
 values (p_operation_id,p_project_id,p_member_id,p_capability,p_blocked,note,actor);
 return p_operation_id;
end;
$$;
create function public.sbuild_project_submission_candidates(p_project_id uuid,p_capability text)
returns table(member_id uuid,full_name text,role text,blocked boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_capability is null or p_capability not in ('material_request','project_issue') then raise invalid_parameter_value; end if;
 return query select p.user_id,p.full_name::text,p.role::text,coalesce(latest.blocked,false)
 from public.sbuild_project_members m join public.sbuild_profiles p on p.user_id=m.user_id
 left join lateral (
   select o.blocked from public.sbuild_project_submission_overrides o
   where o.project_id=m.project_id and o.member_id=m.user_id and o.capability=p_capability order by o.revision desc limit 1
 ) latest on true
 where m.project_id=p_project_id and p.active and p.role='worker' order by p.full_name,p.user_id;
end;
$$;

create function sbuild_private.enforce_project_submission_block()
returns trigger language plpgsql security definer set search_path = '' as $submission$
declare
 person uuid;
 capability_key text;
begin
 if (select auth.uid()) is null then return new; end if;
 if tg_table_name='sbuild_material_requests' then
   person := new.requested_by;
   capability_key := 'material_request';
 elsif tg_table_name='sbuild_issues' then
   person := new.reported_by;
   capability_key := 'project_issue';
 else raise invalid_parameter_value;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:project-submission:'||new.project_id||':'||person||':'||capability_key,0));
 if (select o.blocked from public.sbuild_project_submission_overrides o
    where o.project_id=new.project_id and o.member_id=person and o.capability=capability_key order by o.revision desc limit 1) is true then
   raise insufficient_privilege using message='Подання цього типу обмежене для працівника на вибраному об’єкті';
 end if;
 return new;
end;
$submission$;
revoke execute on function sbuild_private.enforce_project_submission_block() from public,anon,authenticated,service_role;
create trigger enforce_material_request_submission_block before insert on public.sbuild_material_requests
 for each row execute function sbuild_private.enforce_project_submission_block();
create trigger enforce_project_issue_submission_block before insert on public.sbuild_issues
 for each row execute function sbuild_private.enforce_project_submission_block();
revoke execute on function public.sbuild_set_project_submission_block(uuid,uuid,uuid,text,boolean,text),
 public.sbuild_project_submission_candidates(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_set_project_submission_block(uuid,uuid,uuid,text,boolean,text),
 public.sbuild_project_submission_candidates(uuid,text) to authenticated;
notify pgrst, 'reload schema';
commit;
