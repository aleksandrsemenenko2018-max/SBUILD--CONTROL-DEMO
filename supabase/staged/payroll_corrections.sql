-- Apply after weekly_payroll_review.sql. Corrections are accounting records, separate from any transfer.
begin;

create table sbuild_private.payroll_corrections (
  id uuid primary key,
  payout_id uuid not null references public.sbuild_weekly_payouts(id),
  proposed_by uuid not null references public.sbuild_profiles(user_id),
  delta_cents bigint not null check (delta_cents <> 0 and delta_cents between -100000000000000 and 100000000000000),
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  state text not null default 'proposed' check (state in ('proposed', 'approved', 'rejected')),
  revision integer not null default 1 check (revision between 1 and 2),
  decided_by uuid references public.sbuild_profiles(user_id),
  decision_note text check (char_length(btrim(decision_note)) between 1 and 1000),
  decided_at timestamptz,
  check (decided_by is distinct from proposed_by),
  check ((state = 'proposed' and revision = 1 and decided_by is null and decision_note is null and decided_at is null)
    or (state <> 'proposed' and revision = 2 and decided_by is not null and decision_note is not null and decided_at is not null))
);
create index payroll_corrections_payout_idx on sbuild_private.payroll_corrections (payout_id, created_at, id);
alter table sbuild_private.payroll_corrections enable row level security;
revoke all on sbuild_private.payroll_corrections from public, anon, authenticated, service_role;

create function sbuild_private.propose_payroll_correction(pid uuid, payout uuid, correction uuid, delta bigint, note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  paid public.sbuild_weekly_payouts%rowtype;
  previous sbuild_private.payroll_corrections%rowtype;
begin
  if actor is null or coalesce(sbuild_private.payroll_duty(pid), '') <> 'accountant' then
    raise insufficient_privilege using message = 'Only the project accountant can propose a payroll correction';
  end if;
  if correction is null or delta is null or delta = 0 or delta not between -100000000000000 and 100000000000000
    or note is null or char_length(btrim(note)) not between 1 and 1000 then
    raise check_violation using message = 'An exact nonzero correction and a note are required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-payroll-access:' || pid || ':' || actor, 0));
  if coalesce(sbuild_private.payroll_duty(pid), '') <> 'accountant' then raise insufficient_privilege; end if;
  select * into paid from public.sbuild_weekly_payouts item
  where item.id = payout and item.project_id = pid and item.status = 'paid' and item.worker_id <> actor;
  if not found then raise insufficient_privilege using message = 'The recorded payout is unavailable'; end if;

  perform sbuild_private.lock_brigade_pay_week(pid, paid.week_start);
  insert into sbuild_private.payroll_corrections (id, payout_id, proposed_by, delta_cents, reason)
  values (correction, payout, actor, delta, btrim(note))
  on conflict (id) do nothing;
  if not found then
    select * into previous from sbuild_private.payroll_corrections item where item.id = correction;
    if previous.payout_id is distinct from payout or previous.proposed_by is distinct from actor
      or previous.delta_cents is distinct from delta or previous.reason is distinct from btrim(note) then
      raise check_violation using message = 'This correction identifier is in use';
    end if;
    return correction;
  end if;
  insert into sbuild_private.payroll_review_audit (actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_payroll_corrections', correction, 'insert', jsonb_build_object(
    'project_id', pid, 'payout_id', payout, 'state', 'proposed', 'revision', 1,
    'delta_cents', delta, 'note', btrim(note)));
  return correction;
end;
$$;

create function sbuild_private.decide_payroll_correction(pid uuid, correction uuid, expected_revision integer,
  approve boolean, note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  source_week date;
  paid public.sbuild_weekly_payouts%rowtype;
  proposal sbuild_private.payroll_corrections%rowtype;
  approved_delta numeric;
  next_state text;
begin
  if actor is null or coalesce(sbuild_private.payroll_duty(pid), '') not in ('director', 'approver') then
    raise insufficient_privilege using message = 'Only an independent project approver can decide a correction';
  end if;
  if expected_revision is null or approve is null or note is null or char_length(btrim(note)) not between 1 and 1000 then
    raise check_violation using message = 'A correction decision and note are required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-payroll-access:' || pid || ':' || actor, 0));
  if coalesce(sbuild_private.payroll_duty(pid), '') not in ('director', 'approver') then raise insufficient_privilege; end if;
  select payout.week_start into source_week
  from sbuild_private.payroll_corrections item
  join public.sbuild_weekly_payouts payout on payout.id = item.payout_id
  where item.id = correction and payout.project_id = pid and payout.status = 'paid'
    and payout.worker_id <> actor and item.proposed_by <> actor;
  if not found then raise insufficient_privilege using message = 'The payroll correction is unavailable'; end if;
  perform sbuild_private.lock_brigade_pay_week(pid, source_week);
  select * into strict proposal from sbuild_private.payroll_corrections item where item.id = correction;
  if proposal.revision <> expected_revision then
    raise serialization_failure using message = 'This correction changed; refresh the journal';
  end if;
  if proposal.state <> 'proposed' then raise check_violation using message = 'The correction already has a decision'; end if;

  if approve then
    select * into strict paid from public.sbuild_weekly_payouts item where item.id = proposal.payout_id;
    select coalesce(sum(item.delta_cents), 0) into approved_delta
    from sbuild_private.payroll_corrections item where item.payout_id = paid.id and item.state = 'approved';
    if paid.amount * 100 <> trunc(paid.amount * 100)
      or paid.amount * 100 + approved_delta + proposal.delta_cents not between 0 and 100000000000000 then
      raise check_violation using message = 'The corrected amount is outside the supported kopeck range';
    end if;
  end if;
  next_state := case when approve then 'approved' else 'rejected' end;
  update sbuild_private.payroll_corrections
  set state = next_state, revision = 2, decided_by = actor, decision_note = btrim(note), decided_at = clock_timestamp()
  where id = correction;
  insert into sbuild_private.payroll_review_audit (actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_payroll_corrections', correction, 'update', jsonb_build_object(
    'project_id', pid, 'payout_id', proposal.payout_id, 'old_state', 'proposed',
    'state', next_state, 'revision', 2, 'delta_cents', proposal.delta_cents, 'note', btrim(note)));
  return 2;
end;
$$;

create function sbuild_private.payroll_correction_journal(pid uuid, start_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  duty text := sbuild_private.payroll_duty(pid);
  items jsonb;
begin
  if (select auth.uid()) is null or duty is null then
    raise insufficient_privilege using message = 'This payroll correction journal is unavailable';
  end if;
  perform sbuild_private.validate_payroll_review_week(start_day);
  select coalesce(jsonb_agg(to_jsonb(line) order by line.full_name, line.payout_id), '[]'::jsonb)
  into items from (
    select paid.id as payout_id, paid.worker_id, profile.full_name, paid.amount * 100 as paid_amount_cents,
      corrections.adjustment_cents, paid.amount * 100 + corrections.adjustment_cents as net_cents, corrections.history
    from public.sbuild_weekly_payouts paid
    join public.sbuild_profiles profile on profile.user_id = paid.worker_id
    cross join lateral (
      select coalesce(sum(item.delta_cents) filter (where item.state = 'approved'), 0) as adjustment_cents,
        coalesce(jsonb_agg(to_jsonb(item) order by item.created_at, item.id), '[]'::jsonb) as history
      from sbuild_private.payroll_corrections item where item.payout_id = paid.id
    ) corrections
    where paid.project_id = pid and paid.week_start = start_day and paid.status = 'paid'
  ) line;
  return jsonb_build_object('duty', duty, 'items', items);
end;
$$;

create function public.sbuild_propose_payroll_correction(
  p_project_id uuid, p_payout_id uuid, p_correction_id uuid, p_delta_cents bigint, p_note text)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.propose_payroll_correction(p_project_id, p_payout_id, p_correction_id, p_delta_cents, p_note)
$$;
create function public.sbuild_decide_payroll_correction(
  p_project_id uuid, p_correction_id uuid, p_expected_revision integer, p_approve boolean, p_note text)
returns integer language sql security invoker set search_path = '' as $$
  select sbuild_private.decide_payroll_correction(p_project_id, p_correction_id, p_expected_revision, p_approve, p_note)
$$;
create function public.sbuild_payroll_correction_journal(p_project_id uuid, p_week_start date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select sbuild_private.payroll_correction_journal(p_project_id, p_week_start)
$$;

revoke execute on function
  sbuild_private.propose_payroll_correction(uuid, uuid, uuid, bigint, text),
  sbuild_private.decide_payroll_correction(uuid, uuid, integer, boolean, text),
  sbuild_private.payroll_correction_journal(uuid, date),
  public.sbuild_propose_payroll_correction(uuid, uuid, uuid, bigint, text),
  public.sbuild_decide_payroll_correction(uuid, uuid, integer, boolean, text),
  public.sbuild_payroll_correction_journal(uuid, date)
  from public, anon, service_role;
grant execute on function
  sbuild_private.propose_payroll_correction(uuid, uuid, uuid, bigint, text),
  sbuild_private.decide_payroll_correction(uuid, uuid, integer, boolean, text),
  sbuild_private.payroll_correction_journal(uuid, date),
  public.sbuild_propose_payroll_correction(uuid, uuid, uuid, bigint, text),
  public.sbuild_decide_payroll_correction(uuid, uuid, integer, boolean, text),
  public.sbuild_payroll_correction_journal(uuid, date)
  to authenticated;

notify pgrst, 'reload schema';
commit;
