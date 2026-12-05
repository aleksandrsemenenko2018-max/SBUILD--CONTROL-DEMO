-- Stage on an isolated environment. Configuration never posts financial or payroll transactions.
begin;

create table public.sbuild_finance_adjustment_rules (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  kind text not null check (kind in ('tax','withholding','compensation')),
  direction text not null check (direction in ('cost_increase','cost_decrease','payout_increase','payout_decrease')),
  method text not null check (method in ('percentage','fixed')),
  basis_description text not null check (char_length(basis_description) between 1 and 240),
  source_reference text not null check (char_length(source_reference) between 1 and 240),
  basis_cents bigint check (basis_cents between 0 and 100000000000000),
  rate_percent numeric check (rate_percent between 0 and 9999.9999 and rate_percent = trunc(rate_percent,4)),
  fixed_cents bigint check (fixed_cents between 0 and 100000000000000),
  amount_cents bigint not null check (amount_cents between 0 and 9007199254740991),
  status text not null default 'draft' check (status in ('draft','returned','approved','retired')),
  revision integer not null default 1 check (revision > 0),
  created_by uuid not null references public.sbuild_profiles(user_id),
  created_at timestamptz not null default statement_timestamp(),
  reviewed_by uuid references public.sbuild_profiles(user_id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) between 1 and 500),
  check (kind <> 'withholding' or direction = 'payout_decrease'),
  check ((method = 'percentage' and basis_cents is not null and rate_percent is not null and fixed_cents is null)
    or (method = 'fixed' and fixed_cents is not null and basis_cents is null and rate_percent is null)),
  check ((status = 'draft' and reviewed_by is null and reviewed_at is null and review_note is null)
    or (status <> 'draft' and reviewed_by is not null and reviewed_at is not null and review_note is not null))
);
create index sbuild_finance_adjustment_rules_project_idx
  on public.sbuild_finance_adjustment_rules (project_id,status,created_at);

create table public.sbuild_finance_adjustment_rule_events (
  rule_id uuid not null references public.sbuild_finance_adjustment_rules(id),
  revision integer not null,
  actor_id uuid not null references public.sbuild_profiles(user_id),
  snapshot jsonb not null,
  recorded_at timestamptz not null default statement_timestamp(),
  primary key (rule_id,revision)
);

alter table public.sbuild_finance_adjustment_rules enable row level security;
alter table public.sbuild_finance_adjustment_rule_events enable row level security;
revoke all on public.sbuild_finance_adjustment_rules,public.sbuild_finance_adjustment_rule_events
  from public,anon,authenticated;
grant select on public.sbuild_finance_adjustment_rules,public.sbuild_finance_adjustment_rule_events to authenticated;

create function sbuild_private.can_configure_finance_adjustment(pid uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.sbuild_profiles p
    where p.user_id = (select auth.uid()) and p.active and p.role = 'owner'
  ) and sbuild_private.can_access_project(pid) is true
$$;
revoke execute on function sbuild_private.can_configure_finance_adjustment(uuid) from public,anon;
grant execute on function sbuild_private.can_configure_finance_adjustment(uuid) to authenticated;

create policy finance_adjustment_owner_read on public.sbuild_finance_adjustment_rules for select to authenticated
  using (sbuild_private.can_configure_finance_adjustment(project_id));
create policy finance_adjustment_history_owner_read on public.sbuild_finance_adjustment_rule_events for select to authenticated
  using (exists (select 1 from public.sbuild_finance_adjustment_rules rule where rule.id = rule_id));

create function sbuild_private.save_finance_adjustment_rule(p_rule_id uuid,p_expected_revision integer,p_project_id uuid,
  p_kind text,p_direction text,p_method text,p_basis_description text,p_source_reference text,
  p_basis_cents bigint,p_rate_percent numeric,p_fixed_cents bigint)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  basis text := btrim(coalesce(p_basis_description,''));
  source text := btrim(coalesce(p_source_reference,''));
  computed numeric;
  saved public.sbuild_finance_adjustment_rules%rowtype;
begin
  if not sbuild_private.can_configure_finance_adjustment(p_project_id) then
    raise insufficient_privilege using message = 'An active director with access to this project is required';
  end if;
  if p_rule_id is null or p_expected_revision is null or p_expected_revision < 0
    or p_kind is null or p_kind not in ('tax','withholding','compensation')
    or p_direction is null or p_direction not in ('cost_increase','cost_decrease','payout_increase','payout_decrease')
    or (p_kind = 'withholding' and p_direction <> 'payout_decrease')
    or char_length(basis) not between 1 and 240 or char_length(source) not between 1 and 240 then
    raise invalid_parameter_value using message = 'Choose the rule type and effect and supply an explicit documentary basis';
  end if;
  if p_method = 'percentage' and p_fixed_cents is null
    and p_basis_cents between 0 and 100000000000000 and p_rate_percent between 0 and 9999.9999
    and p_rate_percent = trunc(p_rate_percent,4) then
    computed := round(p_basis_cents::numeric * p_rate_percent / 100);
  elsif p_method = 'fixed' and p_basis_cents is null and p_rate_percent is null
    and p_fixed_cents between 0 and 100000000000000 then
    computed := p_fixed_cents;
  else
    raise invalid_parameter_value using message = 'Supply the fixed amount or percentage and sample basis, as applicable';
  end if;
  if computed > 9007199254740991 then
    raise numeric_value_out_of_range using message = 'The draft amount exceeds the supported range';
  end if;

  if p_expected_revision = 0 then
    insert into public.sbuild_finance_adjustment_rules
      (id,project_id,kind,direction,method,basis_description,source_reference,basis_cents,rate_percent,fixed_cents,amount_cents,created_by)
      values (p_rule_id,p_project_id,p_kind,p_direction,p_method,basis,source,p_basis_cents,p_rate_percent,p_fixed_cents,computed::bigint,actor)
    on conflict (id) do nothing returning * into saved;
    if not found then
      select * into saved from public.sbuild_finance_adjustment_rules rule
      where rule.id = p_rule_id and rule.project_id = p_project_id and rule.created_by = actor;
      if not found then raise insufficient_privilege using message = 'Draft is not available in this project'; end if;
      if row(saved.kind,saved.direction,saved.method,saved.basis_description,saved.source_reference,
        saved.basis_cents,saved.rate_percent,saved.fixed_cents)
        is distinct from row(p_kind,p_direction,p_method,basis,source,p_basis_cents,p_rate_percent,p_fixed_cents) then
        raise check_violation using message = 'The request ID does not match this draft';
      end if;
      return saved.revision;
    end if;
  else
    select * into saved from public.sbuild_finance_adjustment_rules rule
    where rule.id = p_rule_id and rule.project_id = p_project_id for update;
    if not found then raise insufficient_privilege using message = 'Draft is not available in this project'; end if;
    if saved.revision <> p_expected_revision then
      raise serialization_failure using message = 'Reload the rule before editing';
    end if;
    if saved.status not in ('draft','returned') then
      raise check_violation using message = 'Only a draft or returned rule can be edited';
    end if;
    update public.sbuild_finance_adjustment_rules rule set
      kind = p_kind,direction = p_direction,method = p_method,basis_description = basis,source_reference = source,
      basis_cents = p_basis_cents,rate_percent = p_rate_percent,fixed_cents = p_fixed_cents,amount_cents = computed::bigint,
      status = 'draft',revision = saved.revision + 1,reviewed_by = null,reviewed_at = null,review_note = null
    where rule.id = p_rule_id returning * into saved;
  end if;
  insert into public.sbuild_finance_adjustment_rule_events (rule_id,revision,actor_id,snapshot)
    values (saved.id,saved.revision,actor,to_jsonb(saved));
  return saved.revision;
end;
$$;

create function sbuild_private.advance_finance_adjustment_rule(p_rule_id uuid,p_expected_revision integer,
  p_next_status text,p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  note text := btrim(coalesce(p_note,''));
  saved public.sbuild_finance_adjustment_rules%rowtype;
begin
  select * into saved from public.sbuild_finance_adjustment_rules rule
  where rule.id = p_rule_id and sbuild_private.can_configure_finance_adjustment(rule.project_id) for update;
  if not found then raise insufficient_privilege using message = 'Rule is not available to this director'; end if;
  if saved.revision is distinct from p_expected_revision then
    raise serialization_failure using message = 'Reload the rule before changing its review state';
  end if;
  if char_length(note) not between 1 and 500 or p_next_status is null
    or p_next_status not in ('approved','returned','retired') then
    raise invalid_parameter_value using message = 'Choose the review action and provide a documented decision';
  end if;
  if saved.status = 'retired' or (p_next_status <> 'retired' and saved.status <> 'draft') then
    raise check_violation using message = 'This review action is unavailable for the current rule state';
  end if;
  update public.sbuild_finance_adjustment_rules rule set
    status = p_next_status,
    revision = saved.revision + 1,reviewed_by = actor,reviewed_at = statement_timestamp(),review_note = note
  where rule.id = p_rule_id returning * into saved;
  insert into public.sbuild_finance_adjustment_rule_events (rule_id,revision,actor_id,snapshot)
    values (saved.id,saved.revision,actor,to_jsonb(saved));
  return saved.revision;
end;
$$;

create function public.sbuild_save_finance_adjustment_rule(p_rule_id uuid,p_expected_revision integer,p_project_id uuid,
  p_kind text,p_direction text,p_method text,p_basis_description text,p_source_reference text,
  p_basis_cents bigint,p_rate_percent numeric,p_fixed_cents bigint)
returns integer language sql security invoker set search_path = ''
as $$
  select sbuild_private.save_finance_adjustment_rule(p_rule_id,p_expected_revision,p_project_id,p_kind,p_direction,
    p_method,p_basis_description,p_source_reference,p_basis_cents,p_rate_percent,p_fixed_cents)
$$;

create function public.sbuild_review_finance_adjustment_rule(p_rule_id uuid,p_expected_revision integer,p_approved boolean,p_note text)
returns integer language sql security invoker set search_path = ''
as $$
  select sbuild_private.advance_finance_adjustment_rule(p_rule_id,p_expected_revision,
    case when p_approved is true then 'approved' when p_approved is false then 'returned' end,p_note)
$$;

create function public.sbuild_retire_finance_adjustment_rule(p_rule_id uuid,p_expected_revision integer,p_note text)
returns integer language sql security invoker set search_path = ''
as $$ select sbuild_private.advance_finance_adjustment_rule(p_rule_id,p_expected_revision,'retired',p_note) $$;

revoke execute on function sbuild_private.save_finance_adjustment_rule(uuid,integer,uuid,text,text,text,text,text,bigint,numeric,bigint),
  sbuild_private.advance_finance_adjustment_rule(uuid,integer,text,text),
  public.sbuild_save_finance_adjustment_rule(uuid,integer,uuid,text,text,text,text,text,bigint,numeric,bigint),
  public.sbuild_review_finance_adjustment_rule(uuid,integer,boolean,text),
  public.sbuild_retire_finance_adjustment_rule(uuid,integer,text) from public,anon;
grant execute on function sbuild_private.save_finance_adjustment_rule(uuid,integer,uuid,text,text,text,text,text,bigint,numeric,bigint),
  sbuild_private.advance_finance_adjustment_rule(uuid,integer,text,text),
  public.sbuild_save_finance_adjustment_rule(uuid,integer,uuid,text,text,text,text,text,bigint,numeric,bigint),
  public.sbuild_review_finance_adjustment_rule(uuid,integer,boolean,text),
  public.sbuild_retire_finance_adjustment_rule(uuid,integer,text) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.sbuild_finance_adjustment_rules,public.sbuild_finance_adjustment_rule_events from service_role;
    revoke execute on function sbuild_private.can_configure_finance_adjustment(uuid),
      sbuild_private.save_finance_adjustment_rule(uuid,integer,uuid,text,text,text,text,text,bigint,numeric,bigint),
      sbuild_private.advance_finance_adjustment_rule(uuid,integer,text,text),
      public.sbuild_save_finance_adjustment_rule(uuid,integer,uuid,text,text,text,text,text,bigint,numeric,bigint),
      public.sbuild_review_finance_adjustment_rule(uuid,integer,boolean,text),
      public.sbuild_retire_finance_adjustment_rule(uuid,integer,text) from service_role;
  end if;
end
$$;
notify pgrst, 'reload schema';
commit;
