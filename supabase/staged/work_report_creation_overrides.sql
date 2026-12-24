-- Additive deny-only control. Existing permission and workflow rules still apply.
begin;
create table public.sbuild_work_report_creation_overrides (
 operation_id uuid primary key,
 project_id uuid not null references public.sbuild_projects(id),
 member_id uuid not null references public.sbuild_profiles(user_id),
 blocked boolean not null,
 reason text not null check(char_length(reason) between 1 and 1000),
 changed_by uuid not null references public.sbuild_profiles(user_id),
 changed_at timestamptz not null default statement_timestamp(),
 revision bigint generated always as identity,
 check(member_id<>changed_by)
);
create index work_report_creation_overrides_latest_idx
 on public.sbuild_work_report_creation_overrides(project_id,member_id,revision desc);
alter table public.sbuild_work_report_creation_overrides enable row level security;
revoke all on public.sbuild_work_report_creation_overrides from public,anon,authenticated,service_role;
grant select on public.sbuild_work_report_creation_overrides to authenticated;
create policy work_report_creation_overrides_owner_read on public.sbuild_work_report_creation_overrides
 for select to authenticated using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));

create function public.sbuild_set_work_report_creation_block(
 p_operation_id uuid,p_project_id uuid,p_member_id uuid,p_blocked boolean,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 note text := btrim(p_reason,E' \r\n\t');
 saved public.sbuild_work_report_creation_overrides%rowtype;
begin
 if actor is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_operation_id is null or p_project_id is null or p_member_id is null or p_blocked is null
   or note is null or char_length(note) not between 1 and 1000 then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:report-create:'||p_project_id||':'||p_member_id,0));
 select * into saved from public.sbuild_work_report_creation_overrides where operation_id=p_operation_id;
 if found then
   if (saved.project_id,saved.member_id,saved.blocked,saved.reason,saved.changed_by)
      is distinct from (p_project_id,p_member_id,p_blocked,note,actor) then raise unique_violation; end if;
   return p_operation_id;
 end if;
 perform 1 from public.sbuild_profiles p join public.sbuild_project_members m on m.user_id=p.user_id
   where m.project_id=p_project_id and p.user_id=p_member_id and p.role not in ('owner','client') for share of p,m;
 if not found or actor=p_member_id then raise insufficient_privilege; end if;
 insert into public.sbuild_work_report_creation_overrides(operation_id,project_id,member_id,blocked,reason,changed_by)
 values (p_operation_id,p_project_id,p_member_id,p_blocked,note,actor);
 return p_operation_id;
end;
$$;
create function public.sbuild_work_report_creation_candidates(p_project_id uuid)
returns table(member_id uuid,full_name text,role text,blocked boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 return query select p.user_id,p.full_name::text,p.role::text,coalesce(latest.blocked,false)
 from public.sbuild_project_members m join public.sbuild_profiles p on p.user_id=m.user_id
 left join lateral (
   select o.blocked from public.sbuild_work_report_creation_overrides o
   where o.project_id=m.project_id and o.member_id=m.user_id order by o.revision desc limit 1
 ) latest on true
 where m.project_id=p_project_id and p.role not in ('owner','client') order by p.full_name,p.user_id;
end;
$$;

create function sbuild_private.enforce_work_report_creation_block()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 -- Trusted fixture/import connections without an acting user retain their baseline behavior.
 if (select auth.uid()) is null then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:report-create:'||new.project_id||':'||new.worker_id,0));
 if (select o.blocked from public.sbuild_work_report_creation_overrides o
     where o.project_id=new.project_id and o.member_id=new.worker_id order by o.revision desc limit 1) is true then
   raise insufficient_privilege using message='Work report creation is restricted for this project member';
 end if;
 return new;
end;
$$;
revoke execute on function sbuild_private.enforce_work_report_creation_block() from public,anon,authenticated,service_role;
create trigger enforce_work_report_creation_block before insert on public.sbuild_work_reports
 for each row execute function sbuild_private.enforce_work_report_creation_block();
revoke execute on function public.sbuild_set_work_report_creation_block(uuid,uuid,uuid,boolean,text),
 public.sbuild_work_report_creation_candidates(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_set_work_report_creation_block(uuid,uuid,uuid,boolean,text),
 public.sbuild_work_report_creation_candidates(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
