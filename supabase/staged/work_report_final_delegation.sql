-- Stage after existing work-report, quality, and photo acceptance guards.
begin;

create table public.sbuild_final_approval_delegations (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  delegate_id uuid not null references public.sbuild_profiles(user_id),
  granted_by uuid not null references public.sbuild_profiles(user_id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null check (char_length(reason) between 1 and 500),
  granted_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  revoked_by uuid references public.sbuild_profiles(user_id),
  revoke_reason text check (char_length(revoke_reason) between 1 and 500),
  check (granted_by <> delegate_id and isfinite(starts_at) and isfinite(ends_at) and starts_at < ends_at),
  check ((revoked_at is null and revoked_by is null and revoke_reason is null)
    or (revoked_at is not null and revoked_by is not null and revoke_reason is not null))
);
create index sbuild_final_approval_delegation_scope_idx
  on public.sbuild_final_approval_delegations(project_id,delegate_id,starts_at,ends_at) where revoked_at is null;

-- Existing reports keep the legacy two-stage route.
alter table public.sbuild_work_reports
  add column approval_route text not null default 'two_stage' check (approval_route in ('two_stage','direct'));

create table sbuild_private.work_approval_route_events (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.sbuild_projects(id),
  route text not null check (route in ('two_stage','direct')),
  changed_by uuid not null references public.sbuild_profiles(user_id),
  reason text not null check (char_length(reason) between 1 and 500),
  changed_at timestamptz not null default clock_timestamp()
);
create index sbuild_work_approval_route_events_project_idx
  on sbuild_private.work_approval_route_events(project_id,id desc);
alter table sbuild_private.work_approval_route_events enable row level security;
revoke all on sbuild_private.work_approval_route_events from public,anon,authenticated;

create function sbuild_private.current_work_approval_route(pid uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select coalesce((select event.route from sbuild_private.work_approval_route_events event
    where event.project_id = pid order by event.id desc limit 1),'two_stage')
$$;
revoke execute on function sbuild_private.current_work_approval_route(uuid) from public,anon,authenticated;

create table public.sbuild_work_report_final_approvals (
  report_id uuid primary key references public.sbuild_work_reports(id),
  project_id uuid not null references public.sbuild_projects(id),
  approved_by uuid not null references public.sbuild_profiles(user_id),
  delegation_id uuid references public.sbuild_final_approval_delegations(id),
  approval_route text not null check (approval_route in ('two_stage','direct')),
  approved_at timestamptz not null default clock_timestamp()
);
alter table public.sbuild_final_approval_delegations enable row level security;
alter table public.sbuild_work_report_final_approvals enable row level security;
revoke all on public.sbuild_final_approval_delegations,public.sbuild_work_report_final_approvals from public,anon,authenticated;
grant select on public.sbuild_final_approval_delegations,public.sbuild_work_report_final_approvals to authenticated;

create function sbuild_private.final_approval_owner(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.sbuild_profiles p
    where p.user_id = (select auth.uid()) and p.role = 'owner' and p.active)
    and sbuild_private.can_access_project(pid) is true
$$;
revoke execute on function sbuild_private.final_approval_owner(uuid) from public,anon;
grant execute on function sbuild_private.final_approval_owner(uuid) to authenticated;

create policy final_approval_delegation_read on public.sbuild_final_approval_delegations for select to authenticated
  using (sbuild_private.final_approval_owner(project_id)
    or (delegate_id = (select auth.uid()) and sbuild_private.can_access_project(project_id)));
create policy final_approval_audit_read on public.sbuild_work_report_final_approvals for select to authenticated
  using (sbuild_private.final_approval_owner(project_id)
    or (approved_by = (select auth.uid()) and sbuild_private.can_access_project(project_id)));

create function sbuild_private.get_work_approval_route(pid uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not sbuild_private.final_approval_owner(pid) then raise insufficient_privilege; end if;
  return sbuild_private.current_work_approval_route(pid);
end;
$$;

create function sbuild_private.set_work_approval_route(pid uuid, new_route text, explanation text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  reason text := btrim(coalesce(explanation,''));
begin
  if not sbuild_private.final_approval_owner(pid) then raise insufficient_privilege; end if;
  if pid is null or new_route is null or new_route not in ('two_stage','direct')
    or char_length(reason) not between 1 and 500 then
    raise invalid_parameter_value using message = 'Choose a valid report approval route and reason';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('work-approval-route:' || pid,0));
  if sbuild_private.current_work_approval_route(pid) = new_route then return true; end if;
  insert into sbuild_private.work_approval_route_events(project_id,route,changed_by,reason)
    values (pid,new_route,actor,reason);
  return true;
end;
$$;

create function sbuild_private.grant_final_approval_delegation(p_delegation_id uuid,p_project_id uuid,
  p_delegate_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  explanation text := btrim(coalesce(p_reason,''));
  existing public.sbuild_final_approval_delegations%rowtype;
begin
  if not sbuild_private.final_approval_owner(p_project_id) then
    raise insufficient_privilege using message = 'An active director with project access is required';
  end if;
  if p_delegation_id is null or p_delegate_id is null or actor = p_delegate_id
    or p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at)
    or p_ends_at <= p_starts_at or char_length(explanation) not between 1 and 500 then
    raise invalid_parameter_value using message = 'Choose a project delegate, finite period and reason';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('final-approval:' || p_project_id || ':' || p_delegate_id,0));
  select * into existing from public.sbuild_final_approval_delegations d where d.id = p_delegation_id;
  if found then
    if row(existing.project_id,existing.delegate_id,existing.granted_by,existing.starts_at,existing.ends_at,existing.reason)
      is distinct from row(p_project_id,p_delegate_id,actor,p_starts_at,p_ends_at,explanation) then
      raise check_violation using message = 'The delegation ID does not match this request';
    end if;
    return p_delegation_id;
  end if;
  if p_ends_at <= clock_timestamp() or not exists (
    select 1 from public.sbuild_project_members member join public.sbuild_profiles p on p.user_id = member.user_id
    where member.project_id = p_project_id and member.user_id = p_delegate_id and p.active
      and p.role in ('foreman','technical_director')
  ) then
    raise invalid_parameter_value using message = 'Choose an active eligible project member and an unexpired period';
  end if;
  if exists (select 1 from public.sbuild_final_approval_delegations d
    where d.project_id = p_project_id and d.delegate_id = p_delegate_id and d.revoked_at is null
      and d.starts_at < p_ends_at and p_starts_at < d.ends_at) then
    raise check_violation using message = 'An overlapping grant already exists for this delegate';
  end if;
  insert into public.sbuild_final_approval_delegations (id,project_id,delegate_id,granted_by,starts_at,ends_at,reason)
    values (p_delegation_id,p_project_id,p_delegate_id,actor,p_starts_at,p_ends_at,explanation);
  return p_delegation_id;
end;
$$;

create function sbuild_private.revoke_final_approval_delegation(p_delegation_id uuid,p_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  explanation text := btrim(coalesce(p_reason,''));
  grant_row public.sbuild_final_approval_delegations%rowtype;
begin
  select * into grant_row from public.sbuild_final_approval_delegations d
  where d.id = p_delegation_id and sbuild_private.final_approval_owner(d.project_id) for update;
  if not found then raise insufficient_privilege using message = 'Delegation access is required'; end if;
  if grant_row.revoked_at is not null then return true; end if;
  if char_length(explanation) not between 1 and 500 then
    raise invalid_parameter_value using message = 'Enter a revocation reason';
  end if;
  update public.sbuild_final_approval_delegations d
    set revoked_at = clock_timestamp(),revoked_by = actor,revoke_reason = explanation
    where d.id = p_delegation_id;
  return true;
end;
$$;

create function sbuild_private.final_approval_authority(pid uuid,worker uuid,first_reviewer uuid,direct_route boolean,p_lock boolean)
returns table (delegation_id uuid)
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  reviewer_role text;
  match_id uuid;
begin
  if actor is null or actor = worker
    or (not direct_route and (first_reviewer is null or actor = first_reviewer)) then return; end if;
  if p_lock then
    select p.role into reviewer_role from public.sbuild_profiles p where p.user_id = actor and p.active for share;
  else
    select p.role into reviewer_role from public.sbuild_profiles p where p.user_id = actor and p.active;
  end if;
  if reviewer_role = 'owner' and sbuild_private.can_access_project(pid) is true then
    return query select null::uuid;
    return;
  end if;
  if reviewer_role is null or reviewer_role not in ('foreman','technical_director') then return; end if;

  if p_lock then
    perform 1 from public.sbuild_project_members m where m.project_id = pid and m.user_id = actor for share;
    if not found then return; end if;
    select d.id into match_id from public.sbuild_final_approval_delegations d
    where d.project_id = pid and d.delegate_id = actor and d.revoked_at is null
      and d.starts_at <= clock_timestamp() and clock_timestamp() < d.ends_at
    order by d.ends_at,d.id limit 1 for share;
    -- Recheck expiry after any wait for the grant lock.
    if not exists (select 1 from public.sbuild_final_approval_delegations d where d.id = match_id
      and d.revoked_at is null and clock_timestamp() < d.ends_at) then return; end if;
  else
    select d.id into match_id from public.sbuild_final_approval_delegations d
    where d.project_id = pid and d.delegate_id = actor and d.revoked_at is null
      and d.starts_at <= clock_timestamp() and clock_timestamp() < d.ends_at
      and exists (select 1 from public.sbuild_project_members m where m.project_id = pid and m.user_id = actor)
    order by d.ends_at,d.id limit 1;
  end if;
  if match_id is not null then return query select match_id; end if;
end;
$$;
revoke execute on function sbuild_private.final_approval_authority(uuid,uuid,uuid,boolean,boolean) from public,anon,authenticated;

create function sbuild_private.enforce_work_report_final_delegation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  grant_id uuid;
begin
  if tg_op = 'DELETE' then
    if old.status = 'owner_approved' then
      raise check_violation using message = 'Finalized work reports cannot be deleted';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status in ('foreman_approved','owner_approved') or new.foreman_approved_by is not null
      or new.owner_approved_by is not null then
      raise check_violation using message = 'Register a report before recording its review stages';
    end if;
    if actor is not null and new.worker_id is distinct from actor then
      raise insufficient_privilege using message = 'Register reports under their actual author';
    end if;
    if new.project_id is not null then
      perform pg_advisory_xact_lock(hashtextextended('work-approval-route:' || new.project_id,0));
    end if;
    new.approval_route := sbuild_private.current_work_approval_route(new.project_id);
    return new;
  end if;

  if row(new.project_id,new.worker_id,new.approval_route)
    is distinct from row(old.project_id,old.worker_id,old.approval_route) then
    raise check_violation using message = 'Report author, project and approval route are immutable';
  end if;
  if old.status = 'owner_approved' then
    if (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
      raise check_violation using message = 'Finalized work reports are immutable';
    end if;
    return new;
  end if;

  if new.status = 'owner_approved' then
    if not (old.approval_route = 'direct' and old.status is not distinct from 'submitted'
        or old.approval_route = 'two_stage' and old.status is not distinct from 'foreman_approved') then
      raise check_violation using message = 'The report has not reached its final approval stage';
    end if;
    if (to_jsonb(new) - array['status','owner_approved_by','updated_at'])
      is distinct from (to_jsonb(old) - array['status','owner_approved_by','updated_at']) then
      raise check_violation using message = 'Final approval cannot change the reviewed report';
    end if;
    select authority.delegation_id into grant_id
      from sbuild_private.final_approval_authority(old.project_id,old.worker_id,old.foreman_approved_by,old.approval_route = 'direct',true) authority;
    if not found or new.owner_approved_by is distinct from actor then
      raise insufficient_privilege using message = 'An independent authorized final reviewer is required';
    end if;
    insert into public.sbuild_work_report_final_approvals (report_id,project_id,approved_by,delegation_id,approval_route)
      values (old.id,old.project_id,actor,grant_id,old.approval_route);
  elsif new.status = 'foreman_approved' and old.status is distinct from new.status then
    if old.approval_route <> 'two_stage' or old.status is distinct from 'submitted' or actor = old.worker_id or new.foreman_approved_by is distinct from actor
      or actor is null or sbuild_private.can_manage_project(old.project_id) is distinct from true then
      raise insufficient_privilege using message = 'An independent project manager must record first-stage review';
    end if;
    if (to_jsonb(new) - array['status','foreman_approved_by','updated_at'])
      is distinct from (to_jsonb(old) - array['status','foreman_approved_by','updated_at']) then
      raise check_violation using message = 'First-stage approval cannot change the submitted report';
    end if;
  elsif new.status = 'foreman_approved' then
    if (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
      raise check_violation using message = 'Return to submission before editing a reviewed report';
    end if;
  elsif new.foreman_approved_by is not null or new.owner_approved_by is not null then
    raise check_violation using message = 'Approval stamps are set only by review transitions';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_work_report_final_delegation() from public,anon,authenticated;
create trigger enforce_work_report_final_delegation before insert or update or delete on public.sbuild_work_reports
  for each row execute function sbuild_private.enforce_work_report_final_delegation();

create function sbuild_private.can_finalize_work_report(p_report_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.sbuild_work_reports report where report.id = p_report_id
      and ((report.approval_route = 'direct' and report.status = 'submitted')
        or (report.approval_route = 'two_stage' and report.status = 'foreman_approved'))
      and exists (select 1 from sbuild_private.final_approval_authority(
        report.project_id,report.worker_id,report.foreman_approved_by,report.approval_route = 'direct',false))
  )
$$;

create function sbuild_private.finalize_work_report(p_report_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.sbuild_work_reports report set status = 'owner_approved',owner_approved_by = (select auth.uid())
  where report.id = p_report_id and sbuild_private.can_finalize_work_report(report.id);
  if found then return true; end if;
  if exists (select 1 from public.sbuild_work_report_final_approvals approval
    where approval.report_id = p_report_id and approval.approved_by = (select auth.uid())
      and sbuild_private.can_access_project(approval.project_id)) then return true; end if;
  raise insufficient_privilege using message = 'An eligible report and current final approval authority are required';
end;
$$;

create function public.sbuild_get_work_approval_route(p_project_id uuid)
returns text language sql stable security invoker set search_path = ''
as $$ select sbuild_private.get_work_approval_route(p_project_id) $$;
create function public.sbuild_set_work_approval_route(p_project_id uuid,p_route text,p_reason text)
returns boolean language sql security invoker set search_path = ''
as $$ select sbuild_private.set_work_approval_route(p_project_id,p_route,p_reason) $$;

create function public.sbuild_grant_final_approval_delegation(p_delegation_id uuid,p_project_id uuid,
  p_delegate_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_reason text)
returns uuid language sql security invoker set search_path = ''
as $$ select sbuild_private.grant_final_approval_delegation(p_delegation_id,p_project_id,p_delegate_id,p_starts_at,p_ends_at,p_reason) $$;
create function public.sbuild_revoke_final_approval_delegation(p_delegation_id uuid,p_reason text)
returns boolean language sql security invoker set search_path = ''
as $$ select sbuild_private.revoke_final_approval_delegation(p_delegation_id,p_reason) $$;
create function public.sbuild_can_finalize_work_report(p_report_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select sbuild_private.can_finalize_work_report(p_report_id) $$;
create function public.sbuild_finalize_work_report(p_report_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select sbuild_private.finalize_work_report(p_report_id) $$;

revoke execute on function
  sbuild_private.get_work_approval_route(uuid),sbuild_private.set_work_approval_route(uuid,text,text),
  public.sbuild_get_work_approval_route(uuid),public.sbuild_set_work_approval_route(uuid,text,text),
  sbuild_private.grant_final_approval_delegation(uuid,uuid,uuid,timestamptz,timestamptz,text),
  sbuild_private.revoke_final_approval_delegation(uuid,text),sbuild_private.can_finalize_work_report(uuid),
  sbuild_private.finalize_work_report(uuid),
  public.sbuild_grant_final_approval_delegation(uuid,uuid,uuid,timestamptz,timestamptz,text),
  public.sbuild_revoke_final_approval_delegation(uuid,text),public.sbuild_can_finalize_work_report(uuid),
  public.sbuild_finalize_work_report(uuid) from public,anon;
grant execute on function
  sbuild_private.get_work_approval_route(uuid),sbuild_private.set_work_approval_route(uuid,text,text),
  public.sbuild_get_work_approval_route(uuid),public.sbuild_set_work_approval_route(uuid,text,text),
  sbuild_private.grant_final_approval_delegation(uuid,uuid,uuid,timestamptz,timestamptz,text),
  sbuild_private.revoke_final_approval_delegation(uuid,text),sbuild_private.can_finalize_work_report(uuid),
  sbuild_private.finalize_work_report(uuid),
  public.sbuild_grant_final_approval_delegation(uuid,uuid,uuid,timestamptz,timestamptz,text),
  public.sbuild_revoke_final_approval_delegation(uuid,text),public.sbuild_can_finalize_work_report(uuid),
  public.sbuild_finalize_work_report(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.sbuild_final_approval_delegations,public.sbuild_work_report_final_approvals,
      sbuild_private.work_approval_route_events from service_role;
    revoke execute on function sbuild_private.final_approval_owner(uuid),sbuild_private.current_work_approval_route(uuid),
      sbuild_private.final_approval_authority(uuid,uuid,uuid,boolean,boolean),sbuild_private.enforce_work_report_final_delegation(),
      sbuild_private.get_work_approval_route(uuid),sbuild_private.set_work_approval_route(uuid,text,text),
      public.sbuild_get_work_approval_route(uuid),public.sbuild_set_work_approval_route(uuid,text,text),
      sbuild_private.grant_final_approval_delegation(uuid,uuid,uuid,timestamptz,timestamptz,text),
      sbuild_private.revoke_final_approval_delegation(uuid,text),sbuild_private.can_finalize_work_report(uuid),
      sbuild_private.finalize_work_report(uuid),
      public.sbuild_grant_final_approval_delegation(uuid,uuid,uuid,timestamptz,timestamptz,text),
      public.sbuild_revoke_final_approval_delegation(uuid,text),public.sbuild_can_finalize_work_report(uuid),
      public.sbuild_finalize_work_report(uuid) from service_role;
  end if;
end
$$;
notify pgrst, 'reload schema';
commit;
