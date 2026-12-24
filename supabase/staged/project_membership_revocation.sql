-- Apply after the baseline project membership and owner access helpers.
begin;
create table public.sbuild_project_membership_revocations (
  operation_id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  member_id uuid not null references public.sbuild_profiles(user_id),
  revoked_by uuid not null references public.sbuild_profiles(user_id),
  reason text not null check (char_length(reason) between 1 and 1000),
  revoked_at timestamptz not null default statement_timestamp(),
  check (member_id <> revoked_by)
);
create index project_membership_revocations_history_idx
  on public.sbuild_project_membership_revocations(project_id,revoked_at desc,operation_id);
alter table public.sbuild_project_membership_revocations enable row level security;
revoke all on public.sbuild_project_membership_revocations from public,anon,authenticated,service_role;
grant select on public.sbuild_project_membership_revocations to authenticated;
create policy project_membership_revocations_owner_read on public.sbuild_project_membership_revocations
  for select to authenticated using (
    (select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id)
  );

create function public.sbuild_revoke_project_membership(
  p_operation_id uuid,p_project_id uuid,p_member_id uuid,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  note text := btrim(p_reason,E' \r\n\t');
  target_role text;
  saved public.sbuild_project_membership_revocations%rowtype;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
  if p_operation_id is null or p_project_id is null or p_member_id is null or note is null
    or char_length(note) not between 1 and 1000 then
    raise invalid_parameter_value using message='Provide project, member and reason';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild:membership-revocation:' || p_operation_id,0));
  select * into saved from public.sbuild_project_membership_revocations where operation_id=p_operation_id;
  if found then
    if (saved.project_id,saved.member_id,saved.revoked_by,saved.reason) is distinct from
      (p_project_id,p_member_id,actor,note) then
      raise unique_violation using message='Revocation ID already used with different details';
    end if;
    return saved.operation_id;
  end if;
  select p.role into target_role from public.sbuild_profiles p where p.user_id=p_member_id for share;
  if not found or target_role is null or target_role='owner' or actor=p_member_id then
    raise insufficient_privilege using message='Only a non-owner project membership can be revoked';
  end if;
  delete from public.sbuild_project_members where project_id=p_project_id and user_id=p_member_id;
  if not found then raise no_data_found using message='This member has no membership in the selected project'; end if;
  insert into public.sbuild_project_membership_revocations(operation_id,project_id,member_id,revoked_by,reason)
  values (p_operation_id,p_project_id,p_member_id,actor,note);
  return p_operation_id;
end;
$$;
revoke execute on function public.sbuild_revoke_project_membership(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_revoke_project_membership(uuid,uuid,uuid,text) to authenticated;
create function public.sbuild_project_revocation_candidates(p_project_id uuid)
returns table(member_id uuid,full_name text,role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
  return query select p.user_id,p.full_name::text,p.role::text
  from public.sbuild_project_members m join public.sbuild_profiles p on p.user_id=m.user_id
  where m.project_id=p_project_id and p.role not in ('owner','client')
  order by p.full_name,p.user_id;
end;
$$;
revoke execute on function public.sbuild_project_revocation_candidates(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_project_revocation_candidates(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
