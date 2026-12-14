begin;

create table sbuild_private.client_report_payment_attributions (
  payment_id uuid primary key references public.sbuild_project_finance_ledger(id),
  project_id uuid not null,
  period_start date not null,
  period_end date not null,
  confirmed_by uuid not null references public.sbuild_profiles(user_id),
  confirmed_at timestamptz not null default statement_timestamp(),
  foreign key (project_id,period_start,period_end)
    references sbuild_private.client_operation_period_headings(project_id,period_start,period_end)
);
alter table sbuild_private.client_report_payment_attributions enable row level security;
revoke all on sbuild_private.client_report_payment_attributions from public,anon,authenticated,service_role;
create index client_report_payment_interval_idx on sbuild_private.client_report_payment_attributions
  (project_id,period_start,period_end);

create function public.sbuild_confirm_client_report_payment(
  p_project_id uuid,p_start date,p_end date,p_payment_id uuid,p_confirm boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can confirm report payments';
  end if;
  if p_confirm is distinct from true or not exists (
    select 1 from sbuild_private.client_operation_period_headings heading
    where (heading.project_id,heading.period_start,heading.period_end) = (p_project_id,p_start,p_end)
  ) or not exists (
    select 1 from public.sbuild_project_finance_ledger entry
    where entry.id = p_payment_id and entry.project_id = p_project_id and entry.kind = 'customer_payment'
      and not exists (select 1 from public.sbuild_project_finance_ledger reversal
        where reversal.reverses_entry_id = entry.id and reversal.project_id = entry.project_id)
  ) then
    raise check_violation using message = 'Confirm a recorded, unreversed payment for an exact issued report period';
  end if;

  insert into sbuild_private.client_report_payment_attributions
    (payment_id,project_id,period_start,period_end,confirmed_by)
  values (p_payment_id,p_project_id,p_start,p_end,actor)
  on conflict (payment_id) do nothing;
  if not exists (
    select 1 from sbuild_private.client_report_payment_attributions attribution
    where attribution.payment_id = p_payment_id and
      (attribution.project_id,attribution.period_start,attribution.period_end) = (p_project_id,p_start,p_end)
  ) then
    raise unique_violation using message = 'This payment is already attributed to another report';
  end if;
  return p_payment_id;
end
$$;

create function public.sbuild_client_report_payments(p_project_id uuid,p_start date,p_end date)
returns table(payment_id uuid,amount_cents text,occurred_on date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can read report payments';
  end if;
  return query
  select entry.id, entry.amount_cents::text, entry.occurred_on
  from sbuild_private.client_report_payment_attributions attribution
  join public.sbuild_project_finance_ledger entry on entry.id = attribution.payment_id
    and entry.project_id = attribution.project_id and entry.kind = 'customer_payment'
  where (attribution.project_id,attribution.period_start,attribution.period_end) = (p_project_id,p_start,p_end)
    and not exists (select 1 from public.sbuild_project_finance_ledger reversal
      where reversal.reverses_entry_id = entry.id and reversal.project_id = entry.project_id)
  order by entry.occurred_on,entry.id;
end
$$;
revoke execute on function public.sbuild_confirm_client_report_payment(uuid,date,date,uuid,boolean),
  public.sbuild_client_report_payments(uuid,date,date) from public,anon,service_role;
grant execute on function public.sbuild_confirm_client_report_payment(uuid,date,date,uuid,boolean),
  public.sbuild_client_report_payments(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
commit;
