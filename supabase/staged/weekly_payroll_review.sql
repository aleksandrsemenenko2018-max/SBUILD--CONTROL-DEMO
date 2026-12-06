-- Apply after attendance_weekly_payroll.sql and brigade_pay.sql.
begin;

create table sbuild_private.payroll_project_access (
  project_id uuid not null references public.sbuild_projects(id),
  user_id uuid not null references public.sbuild_profiles(user_id),
  duty text not null check (duty in ('accountant', 'approver')),
  primary key (project_id, user_id)
);

create table sbuild_private.payroll_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.sbuild_projects(id),
  worker_id uuid not null references public.sbuild_profiles(user_id),
  week_start date not null,
  revision integer not null check (revision > 0),
  state text not null check (state in ('reviewed', 'returned', 'approved')),
  amount numeric not null check (amount > 0 and amount <= 1000000000000 and amount = trunc(amount, 2)),
  reviewed_by uuid not null references public.sbuild_profiles(user_id),
  decided_by uuid references public.sbuild_profiles(user_id),
  unique (project_id, worker_id, week_start),
  check (reviewed_by <> worker_id and decided_by is distinct from worker_id),
  check ((state = 'reviewed') = (decided_by is null))
);
create table sbuild_private.payroll_review_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  entity_table text not null,
  entity_id uuid not null,
  action text not null,
  details jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table sbuild_private.payroll_review_audit enable row level security;
alter table sbuild_private.payroll_project_access enable row level security;
alter table sbuild_private.payroll_reviews enable row level security;
revoke all on sbuild_private.payroll_project_access, sbuild_private.payroll_reviews, sbuild_private.payroll_review_audit
  from public, anon, authenticated, service_role;

create function sbuild_private.payroll_duty(pid uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select case when profile.role = 'owner' then 'director' else access.duty end
  from public.sbuild_profiles profile
  left join sbuild_private.payroll_project_access access
    on access.project_id = pid and access.user_id = profile.user_id
  where profile.user_id = (select auth.uid()) and profile.active
    and (profile.role = 'owner' or exists (
      select 1 from public.sbuild_project_members member
      where member.project_id = pid and member.user_id = profile.user_id
    ))
$$;

create function sbuild_private.set_payroll_project_access(pid uuid, target uuid, new_duty text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  previous_duty text;
begin
  if actor is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'Only the director can manage payroll access';
  end if;
  if pid is null or target is null or target = actor
    or (new_duty is not null and new_duty not in ('accountant', 'approver')) then
    raise check_violation using message = 'Invalid payroll delegation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-payroll-access:' || pid || ':' || target, 0));
  if new_duty is not null and not exists (
    select 1 from public.sbuild_project_members member
    join public.sbuild_profiles profile on profile.user_id = member.user_id
    where member.project_id = pid and member.user_id = target and profile.active and profile.role <> 'owner'
  ) then raise check_violation using message = 'Select an active project member'; end if;

  select access.duty into previous_duty from sbuild_private.payroll_project_access access
  where access.project_id = pid and access.user_id = target;
  if previous_duty is not distinct from new_duty then return; end if;
  if new_duty is null then
    delete from sbuild_private.payroll_project_access where project_id = pid and user_id = target;
  else
    insert into sbuild_private.payroll_project_access (project_id, user_id, duty)
    values (pid, target, new_duty)
    on conflict (project_id, user_id) do update set duty = excluded.duty;
  end if;
  insert into sbuild_private.payroll_review_audit (actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_payroll_project_access', pid, 'update',
    jsonb_build_object('user_id', target, 'previous_duty', previous_duty, 'duty', new_duty));
end;
$$;

create function sbuild_private.payroll_project_roster(pid uuid)
returns table (user_id uuid, full_name text, duty text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'Only the director can list payroll delegates';
  end if;
  return query select profile.user_id, profile.full_name, access.duty
  from public.sbuild_project_members member
  join public.sbuild_profiles profile on profile.user_id = member.user_id
  left join sbuild_private.payroll_project_access access
    on access.project_id = member.project_id and access.user_id = member.user_id
  where member.project_id = pid and profile.active and profile.role <> 'owner'
  order by profile.full_name, profile.user_id;
end;
$$;

create function sbuild_private.validate_payroll_review_week(start_day date)
returns void language plpgsql stable security invoker set search_path = '' as $$
begin
  if start_day is null or not isfinite(start_day) or extract(isodow from start_day) <> 1
    or start_day > timezone('Europe/Kyiv', statement_timestamp())::date - 7 then
    raise check_violation using message = 'Select a closed Monday-to-Sunday period';
  end if;
end;
$$;

create function sbuild_private.payroll_review_sheet(pid uuid, start_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  duty text := sbuild_private.payroll_duty(pid);
  items jsonb;
begin
  if (select auth.uid()) is null or duty is null then
    raise insufficient_privilege using message = 'This payroll review sheet is unavailable';
  end if;
  perform sbuild_private.validate_payroll_review_week(start_day);
  select coalesce(jsonb_agg(to_jsonb(line) order by line.full_name, line.worker_id), '[]'::jsonb)
  into items from (
    select totals.worker_id, profile.full_name, totals.earned_amount, totals.missing_rate_count,
      review.amount as reviewed_amount, review.reviewed_by, review.decided_by,
      coalesce(review.revision, 0) as revision,
      case when paid.id is not null then 'paid' else coalesce(review.state, 'pending') end as state
    from sbuild_private.work_week_totals(pid, start_day, null) totals
    join public.sbuild_profiles profile on profile.user_id = totals.worker_id
    left join sbuild_private.payroll_reviews review
      on review.project_id = pid and review.week_start = start_day and review.worker_id = totals.worker_id
    left join public.sbuild_weekly_payouts paid on paid.project_id = pid and paid.week_start = start_day
      and paid.worker_id = totals.worker_id and paid.status = 'paid'
  ) line;
  return jsonb_build_object('duty', duty, 'items', items);
end;
$$;

create function sbuild_private.review_weekly_payroll(pid uuid, worker uuid, start_day date,
  expected_revision integer, decision text, reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  duty text;
  prior sbuild_private.payroll_reviews%rowtype;
  payable numeric;
  missing_rates bigint;
  next_revision integer;
  next_state text;
  saved_id uuid;
begin
  if actor is null or actor = worker then
    raise insufficient_privilege using message = 'An independent payroll reviewer is required';
  end if;
  if pid is null or worker is null or expected_revision is null or expected_revision < 0 or decision is null
    or decision not in ('account_review', 'approve', 'return')
    or reason is null or char_length(btrim(reason)) not between 1 and 1000 then
    raise check_violation using message = 'A valid payroll action and note are required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-payroll-access:' || pid || ':' || actor, 0));
  duty := sbuild_private.payroll_duty(pid);
  if duty is null or (decision = 'account_review' and duty <> 'accountant')
    or (decision <> 'account_review' and duty not in ('director', 'approver')) then
    raise insufficient_privilege using message = 'This payroll decision is unavailable';
  end if;
  perform sbuild_private.validate_payroll_review_week(start_day);
  perform sbuild_private.lock_brigade_pay_week(pid, start_day);
  if exists (select 1 from public.sbuild_weekly_payouts paid where paid.project_id = pid
    and paid.week_start = start_day and paid.worker_id = worker and paid.status = 'paid') then
    raise check_violation using message = 'Recorded payouts require a separate adjustment';
  end if;
  select * into prior from sbuild_private.payroll_reviews item
  where item.project_id = pid and item.week_start = start_day and item.worker_id = worker;
  if coalesce(prior.revision, 0) <> expected_revision then
    raise serialization_failure using message = 'This payroll review changed; refresh the sheet';
  end if;

  if decision <> 'return' then
    select totals.earned_amount, totals.missing_rate_count into payable, missing_rates
    from sbuild_private.work_week_totals(pid, start_day, worker) totals;
    if not found or missing_rates > 0 or payable <= 0 or payable > 1000000000000
      or payable <> trunc(payable, 2) then
      raise check_violation using message = 'Approved work with complete payable rates is required';
    end if;
  end if;
  if decision = 'account_review' then
    if prior.state in ('reviewed', 'approved') and prior.amount = payable then
      raise check_violation using message = 'An unchanged review must be returned before resubmission';
    end if;
    next_state := 'reviewed';
  else
    if prior.reviewed_by = actor or prior.state is null
      or (decision = 'approve' and prior.state <> 'reviewed')
      or (decision = 'return' and prior.state not in ('reviewed', 'approved')) then
      raise check_violation using message = 'Independent accountant review is required';
    end if;
    if decision = 'approve' and prior.amount is distinct from payable then
      raise check_violation using message = 'Payable amount changed; a new accountant review is required';
    end if;
    next_state := case when decision = 'approve' then 'approved' else 'returned' end;
  end if;
  next_revision := expected_revision + 1;
  insert into sbuild_private.payroll_reviews as review
    (project_id, worker_id, week_start, revision, state, amount, reviewed_by, decided_by)
  values (pid, worker, start_day, next_revision, next_state,
    case when decision = 'account_review' then payable else prior.amount end,
    case when decision = 'account_review' then actor else prior.reviewed_by end,
    case when decision = 'account_review' then null else actor end)
  on conflict (project_id, worker_id, week_start) do update set
    revision = excluded.revision, state = excluded.state, amount = excluded.amount,
    reviewed_by = excluded.reviewed_by, decided_by = excluded.decided_by
  returning review.id into saved_id;
  insert into sbuild_private.payroll_review_audit (actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_payroll_reviews', saved_id, 'update',
    jsonb_build_object('project_id', pid, 'worker_id', worker, 'week_start', start_day,
      'old_state', prior.state, 'state', next_state, 'revision', next_revision, 'note', btrim(reason),
      'amount', case when decision = 'account_review' then payable else prior.amount end));
  return next_revision;
end;
$$;

-- Keep historical paid rows idempotent. The existing implementation continues to enforce brigade allocation.
alter function sbuild_private.record_weekly_payout(uuid, uuid, date) rename to record_approved_weekly_payout;
revoke execute on function sbuild_private.record_approved_weekly_payout(uuid, uuid, date)
  from public, anon, authenticated, service_role;
revoke execute on function sbuild_private.record_weekly_payout_without_brigade_lock(uuid, uuid, date)
  from public, anon, authenticated, service_role;

create function sbuild_private.record_weekly_payout(pid uuid, worker uuid, start_day date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  payout_id uuid;
  reviewed_amount numeric;
  actual_amount numeric;
begin
  if (select auth.uid()) is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'Only the director can record a payout';
  end if;
  perform sbuild_private.validate_payroll_review_week(start_day);
  if pid is null or worker is null then raise check_violation; end if;
  perform sbuild_private.lock_brigade_pay_week(pid, start_day);
  select paid.id into payout_id from public.sbuild_weekly_payouts paid
  where paid.project_id = pid and paid.week_start = start_day and paid.worker_id = worker and paid.status = 'paid';
  if found then return payout_id; end if;

  select review.amount into reviewed_amount from sbuild_private.payroll_reviews review
  where review.project_id = pid and review.week_start = start_day and review.worker_id = worker
    and review.state = 'approved';
  if not found then
    raise check_violation using message = 'Accountant review and independent approval are required';
  end if;
  payout_id := sbuild_private.record_approved_weekly_payout(pid, worker, start_day);
  select paid.amount into actual_amount from public.sbuild_weekly_payouts paid where paid.id = payout_id and paid.status = 'paid';
  if actual_amount is distinct from reviewed_amount then
    raise check_violation using message = 'Payable amount changed; a new accountant review is required';
  end if;
  return payout_id;
end;
$$;

create or replace function public.sbuild_record_weekly_payout(p_project_id uuid, p_worker_id uuid, p_week_start date)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.record_weekly_payout(p_project_id, p_worker_id, p_week_start)
$$;

create function public.sbuild_set_payroll_project_access(p_project_id uuid, p_user_id uuid, p_duty text)
returns void language sql security invoker set search_path = '' as $$
  select sbuild_private.set_payroll_project_access(p_project_id, p_user_id, p_duty)
$$;
create function public.sbuild_payroll_project_roster(p_project_id uuid)
returns table (user_id uuid, full_name text, duty text)
language sql stable security invoker set search_path = '' as $$
  select * from sbuild_private.payroll_project_roster(p_project_id)
$$;
create function public.sbuild_payroll_review_sheet(p_project_id uuid, p_week_start date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select sbuild_private.payroll_review_sheet(p_project_id, p_week_start)
$$;
create function public.sbuild_review_weekly_payroll(p_project_id uuid, p_worker_id uuid, p_week_start date,
  p_expected_revision integer, p_decision text, p_note text)
returns integer language sql security invoker set search_path = '' as $$
  select sbuild_private.review_weekly_payroll(p_project_id, p_worker_id, p_week_start,
    p_expected_revision, p_decision, p_note)
$$;

revoke execute on function sbuild_private.payroll_duty(uuid), sbuild_private.validate_payroll_review_week(date)
  from public, anon, authenticated, service_role;
revoke execute on function
  sbuild_private.set_payroll_project_access(uuid, uuid, text), sbuild_private.payroll_project_roster(uuid),
  sbuild_private.payroll_review_sheet(uuid, date), sbuild_private.review_weekly_payroll(uuid, uuid, date, integer, text, text),
  sbuild_private.record_weekly_payout(uuid, uuid, date), public.sbuild_record_weekly_payout(uuid, uuid, date),
  public.sbuild_set_payroll_project_access(uuid, uuid, text), public.sbuild_payroll_project_roster(uuid),
  public.sbuild_payroll_review_sheet(uuid, date), public.sbuild_review_weekly_payroll(uuid, uuid, date, integer, text, text)
  from public, anon, service_role;
grant execute on function
  sbuild_private.set_payroll_project_access(uuid, uuid, text), sbuild_private.payroll_project_roster(uuid),
  sbuild_private.payroll_review_sheet(uuid, date), sbuild_private.review_weekly_payroll(uuid, uuid, date, integer, text, text),
  sbuild_private.record_weekly_payout(uuid, uuid, date), public.sbuild_record_weekly_payout(uuid, uuid, date),
  public.sbuild_set_payroll_project_access(uuid, uuid, text), public.sbuild_payroll_project_roster(uuid),
  public.sbuild_payroll_review_sheet(uuid, date), public.sbuild_review_weekly_payroll(uuid, uuid, date, integer, text, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
