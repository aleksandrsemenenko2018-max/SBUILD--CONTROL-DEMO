-- Allocate the approved work booked to a brigade lead without reallocating personal wages.
begin;

create table public.sbuild_brigade_teams (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.sbuild_projects(id),
  lead_id uuid not null references public.sbuild_profiles(user_id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  member_ids uuid[] not null check (cardinality(member_ids) >= 2),
  unique (project_id, lead_id)
);

create table public.sbuild_brigade_splits (
  team_id uuid not null references public.sbuild_brigade_teams(id),
  week_start date not null check (extract(isodow from week_start) = 1),
  allocations jsonb not null check (jsonb_typeof(allocations) = 'object'),
  pool_amount numeric not null check (pool_amount > 0),
  proposed_by uuid not null references public.sbuild_profiles(user_id),
  approved_by uuid references public.sbuild_profiles(user_id),
  primary key (team_id, week_start)
);
alter table public.sbuild_brigade_teams enable row level security;
alter table public.sbuild_brigade_splits enable row level security;
revoke all on public.sbuild_brigade_teams, public.sbuild_brigade_splits from public, anon, authenticated;

create function sbuild_private.base_work_week_totals(pid uuid, start_day date, only_worker uuid)
returns table (worker_id uuid, report_count bigint, missing_rate_count bigint, earned_amount numeric)
language sql stable security invoker set search_path = '' as $$
  select report.worker_id, count(*), count(*) filter (where report.worker_rate is null),
    round(coalesce(sum(report.quantity * report.worker_rate), 0), 2)
  from public.sbuild_work_reports report
  where report.project_id = pid and report.status = 'owner_approved'
    and report.work_date >= start_day and report.work_date < start_day + 7
    and (only_worker is null or report.worker_id = only_worker)
  group by report.worker_id
$$;
revoke execute on function sbuild_private.base_work_week_totals(uuid, date, uuid) from public, anon, authenticated;
alter function sbuild_private.record_weekly_payout(uuid, uuid, date) rename to record_weekly_payout_without_brigade_lock;
revoke execute on function sbuild_private.record_weekly_payout_without_brigade_lock(uuid, uuid, date)
  from public, anon, authenticated;

create or replace function sbuild_private.work_week_totals(pid uuid, start_day date, only_worker uuid)
returns table (worker_id uuid, report_count bigint, missing_rate_count bigint, earned_amount numeric)
language sql stable security invoker set search_path = '' as $$
  with approved as (
    select team.lead_id, split.allocations, split.pool_amount
    from public.sbuild_brigade_splits split
    join public.sbuild_brigade_teams team on team.id = split.team_id
    where team.project_id = pid and split.week_start = start_day and split.approved_by is not null
  ), changes as (
    select lead_id as worker_id, -pool_amount as amount from approved
    union all
    select entry.key::uuid, entry.value::numeric / 100 from approved
    cross join lateral jsonb_each_text(allocations) entry
    where entry.value::numeric > 0
  ), net as (
    select changes.worker_id, sum(amount) as amount from changes
    where only_worker is null or changes.worker_id = only_worker
    group by changes.worker_id
  ), base as (
    select * from sbuild_private.base_work_week_totals(pid, start_day, only_worker)
  )
  select coalesce(base.worker_id, net.worker_id), coalesce(base.report_count, 0),
    coalesce(base.missing_rate_count, 0), coalesce(base.earned_amount, 0) + coalesce(net.amount, 0)
  from base full join net on base.worker_id = net.worker_id
$$;
revoke execute on function sbuild_private.work_week_totals(uuid, date, uuid) from public, anon, authenticated;

create function sbuild_private.lock_brigade_pay_week(pid uuid, start_day date)
returns void
language sql volatile security invoker set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('sbuild-brigade:' || pid || ':' || start_day, 0))
$$;
revoke execute on function sbuild_private.lock_brigade_pay_week(uuid, date) from public, anon, authenticated;

create function sbuild_private.record_weekly_payout(pid uuid, worker uuid, start_day date)
returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'Only the owner can record payout';
  end if;
  if pid is not null and start_day is not null and isfinite(start_day) then
    perform sbuild_private.lock_brigade_pay_week(pid, start_day);
    if exists (
      select 1 from public.sbuild_weekly_payouts payout
      where payout.project_id = pid and payout.worker_id = worker and payout.week_start = start_day and payout.status = 'paid'
    ) then
      return sbuild_private.record_weekly_payout_without_brigade_lock(pid, worker, start_day);
    end if;
    if exists (
      select 1 from public.sbuild_brigade_teams team
      join sbuild_private.base_work_week_totals(pid, start_day, worker) base
        on team.lead_id = base.worker_id and base.earned_amount > 0
      where team.project_id = pid and not exists (
        select 1 from public.sbuild_brigade_splits split
        where split.team_id = team.id and split.week_start = start_day and split.approved_by is not null
      )
    ) or exists (
      select 1 from public.sbuild_brigade_splits split
      join public.sbuild_brigade_teams team on team.id = split.team_id
      where team.project_id = pid and split.week_start = start_day and split.approved_by is null
        and split.allocations ? worker::text
    ) then
      raise check_violation using message = 'Approve the brigade allocation before recording payout';
    end if;
  end if;
  return sbuild_private.record_weekly_payout_without_brigade_lock(pid, worker, start_day);
end;
$$;
revoke execute on function sbuild_private.record_weekly_payout(uuid, uuid, date) from public, anon;
grant execute on function sbuild_private.record_weekly_payout(uuid, uuid, date) to authenticated;

-- Rebind existing public wrapper to the locked implementation.
create or replace function public.sbuild_record_weekly_payout(p_project_id uuid, p_worker_id uuid, p_week_start date)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.record_weekly_payout(p_project_id, p_worker_id, p_week_start)
$$;

create function sbuild_private.create_brigade_team(pid uuid, lead uuid, team_name text, members uuid[])
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  team uuid;
begin
  if not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'Only the owner can create a brigade';
  end if;
  if not exists (
    select 1 from public.sbuild_profiles profile
    join public.sbuild_project_members membership on membership.user_id = profile.user_id
    where profile.user_id = lead and profile.active and profile.role = 'brigadier' and membership.project_id = pid
  ) or members is null or cardinality(members) < 1 or lead = any(members)
    or exists (
      select 1 from unnest(members) as member(id)
      where member.id is null or not exists (
        select 1 from sbuild_private.work_assignment_roster(pid) roster where roster.user_id = member.id
      )
    ) or cardinality(members) <> (select count(distinct id) from unnest(members) as member(id)) then
    raise check_violation using message = 'Choose a project brigade lead and distinct active team members';
  end if;
  insert into public.sbuild_brigade_teams (project_id, lead_id, name, member_ids)
  values (pid, lead, btrim(team_name), array_prepend(lead, members)) returning id into team;
  insert into public.sbuild_audit_log (actor_id, entity_table, entity_id, action, details)
  values ((select auth.uid()), 'sbuild_brigade_teams', team, 'insert',
    jsonb_build_object('lead_id', lead, 'members', members));
  return team;
end;
$$;
revoke execute on function sbuild_private.create_brigade_team(uuid, uuid, text, uuid[]) from public, anon;
grant execute on function sbuild_private.create_brigade_team(uuid, uuid, text, uuid[]) to authenticated;

create function public.sbuild_create_brigade_team(p_project_id uuid, p_lead_id uuid, p_name text, p_member_ids uuid[])
returns uuid
language sql security invoker set search_path = '' as $$
  select sbuild_private.create_brigade_team(p_project_id, p_lead_id, p_name, p_member_ids)
$$;
revoke execute on function public.sbuild_create_brigade_team(uuid, uuid, text, uuid[]) from public, anon;
grant execute on function public.sbuild_create_brigade_team(uuid, uuid, text, uuid[]) to authenticated;

create function sbuild_private.brigade_pay_context(pid uuid, start_day date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  owner_access boolean := (select sbuild_private.is_owner());
  result jsonb;
begin
  if actor is null or not sbuild_private.can_access_project(pid) then
    raise insufficient_privilege using message = 'Project brigade payroll is unavailable';
  end if;
  if start_day is null or not isfinite(start_day) or extract(isodow from start_day) <> 1 then
    raise check_violation using message = 'Choose a Monday as the start of the week';
  end if;
  select jsonb_agg(jsonb_build_object(
    'id', team.id, 'name', team.name, 'lead_id', team.lead_id,
    'pool_amount', case when split.approved_by is not null then split.pool_amount else coalesce(base.earned_amount, 0) end,
    'missing_rate_count', coalesce(base.missing_rate_count, 0),
    'allocations', coalesce(split.allocations, '{}'::jsonb),
    'approved', split.approved_by is not null,
    'members', (
      select jsonb_agg(jsonb_build_object('id', profile.user_id, 'name', profile.full_name) order by profile.full_name)
      from public.sbuild_profiles profile where profile.user_id = any(team.member_ids)
    )
  ) order by team.name) into result
  from public.sbuild_brigade_teams team
  left join public.sbuild_brigade_splits split on split.team_id = team.id and split.week_start = start_day
  left join lateral sbuild_private.base_work_week_totals(pid, start_day, team.lead_id) base on true
  where team.project_id = pid and (owner_access or (team.lead_id = actor and exists (
    select 1 from public.sbuild_profiles profile where profile.user_id = actor and profile.role = 'brigadier' and profile.active
  )));
  return coalesce(result, '[]'::jsonb);
end;
$$;
revoke execute on function sbuild_private.brigade_pay_context(uuid, date) from public, anon;
grant execute on function sbuild_private.brigade_pay_context(uuid, date) to authenticated;

create function public.sbuild_brigade_pay_context(p_project_id uuid, p_week_start date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select sbuild_private.brigade_pay_context(p_project_id, p_week_start)
$$;
revoke execute on function public.sbuild_brigade_pay_context(uuid, date) from public, anon;
grant execute on function public.sbuild_brigade_pay_context(uuid, date) to authenticated;

create function sbuild_private.save_brigade_pay_split(tid uuid, start_day date, shares jsonb, approve boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  owner_access boolean := (select sbuild_private.is_owner());
  team public.sbuild_brigade_teams%rowtype;
  base record;
begin
  select * into team from public.sbuild_brigade_teams candidate
  where candidate.id = tid and sbuild_private.can_access_project(candidate.project_id)
    and (owner_access or (candidate.lead_id = actor and exists (
      select 1 from public.sbuild_profiles profile where profile.user_id = actor and profile.role = 'brigadier' and profile.active
    )));
  if not found or (approve is true and not owner_access) then
    raise insufficient_privilege using message = 'Only the owner can approve brigade payouts';
  end if;
  if start_day is null or not isfinite(start_day) or extract(isodow from start_day) <> 1
      or start_day + 7 > timezone('Europe/Kyiv', clock_timestamp())::date or approve is null
      or jsonb_typeof(shares) is distinct from 'object' then
    raise check_violation using message = 'Select a closed Monday-to-Sunday period and a payout split';
  end if;
  perform sbuild_private.lock_brigade_pay_week(team.project_id, start_day);
  if exists (
    select 1 from public.sbuild_brigade_splits split
    where split.team_id = tid and split.week_start = start_day and split.approved_by is not null
  ) then
    raise check_violation using message = 'The approved brigade split is immutable';
  end if;

  if exists (
    select 1 from jsonb_each(shares) share
    where not exists (select 1 from unnest(team.member_ids) member(id) where member.id::text = share.key)
       or jsonb_typeof(share.value) <> 'number' or share.value::text !~ '^[0-9]{1,14}$'
  ) then
    raise check_violation using message = 'Allocate whole kopecks to eligible brigade members';
  end if;
  if exists (
    select 1 from public.sbuild_weekly_payouts paid where paid.project_id = team.project_id
      and paid.week_start = start_day and paid.status = 'paid'
      and (paid.worker_id = team.lead_id or (shares->>paid.worker_id::text)::numeric > 0)
  ) then
    raise check_violation using message = 'A payout has already been recorded for a worker in this split';
  end if;
  select * into base from sbuild_private.base_work_week_totals(team.project_id, start_day, team.lead_id);
  if not found or base.missing_rate_count > 0 or base.earned_amount <= 0
      or (select coalesce(sum(share.value::numeric), 0) from jsonb_each_text(shares) share) <> base.earned_amount * 100 then
    raise check_violation using message = 'The split must match the finalized brigade earnings exactly';
  end if;

  insert into public.sbuild_brigade_splits as split (
    team_id, week_start, allocations, pool_amount, proposed_by, approved_by
  ) values (tid, start_day, shares, base.earned_amount, actor, case when approve then actor end)
  on conflict (team_id, week_start) do update set
    allocations = excluded.allocations, pool_amount = excluded.pool_amount,
    proposed_by = case when approve then split.proposed_by else actor end,
    approved_by = excluded.approved_by;
  insert into public.sbuild_audit_log (actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_brigade_splits', tid, 'update',
    jsonb_build_object('week_start', start_day, 'allocations', shares, 'approved', approve));
end;
$$;
revoke execute on function sbuild_private.save_brigade_pay_split(uuid, date, jsonb, boolean) from public, anon;
grant execute on function sbuild_private.save_brigade_pay_split(uuid, date, jsonb, boolean) to authenticated;

create function public.sbuild_save_brigade_pay_split(
  p_team_id uuid, p_week_start date, p_allocations jsonb, p_approve boolean
)
returns void language sql security invoker set search_path = '' as $$
  select sbuild_private.save_brigade_pay_split(p_team_id, p_week_start, p_allocations, p_approve)
$$;
revoke execute on function public.sbuild_save_brigade_pay_split(uuid, date, jsonb, boolean) from public, anon;
grant execute on function public.sbuild_save_brigade_pay_split(uuid, date, jsonb, boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
