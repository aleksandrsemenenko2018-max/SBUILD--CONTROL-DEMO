begin;

create table sbuild_private.client_report_balances (
  project_id uuid not null references public.sbuild_projects(id),
  period_start date not null,
  period_end date not null,
  totals jsonb not null,
  primary key (project_id, period_start, period_end)
);
alter table sbuild_private.client_report_balances enable row level security;
revoke all on sbuild_private.client_report_balances from public, anon, authenticated, service_role;

create function sbuild_private.freeze_client_report_balance()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into sbuild_private.client_report_balances (project_id, period_start, period_end, totals)
  select operation.project_id, new.period_start, new.period_end, (
    select jsonb_build_object(
      'charged_cents', coalesce(sum(entry.amount_cents) filter (where entry.kind = 'customer_charge'), 0)::text,
      'paid_cents', coalesce(sum(entry.amount_cents) filter (where entry.kind = 'customer_payment'), 0)::text,
      'advance_cents', coalesce(sum(entry.amount_cents) filter (where entry.kind = 'customer_advance'), 0)::text,
      'refunded_cents', coalesce(sum(entry.amount_cents) filter (where entry.kind = 'customer_refund'), 0)::text
    )
    from public.sbuild_project_finance_ledger entry
    where entry.project_id = operation.project_id and entry.occurred_on <= new.period_end
      and entry.kind in ('customer_charge', 'customer_payment', 'customer_advance', 'customer_refund')
      and not exists (
        select 1 from public.sbuild_project_finance_ledger reversal
        where reversal.reverses_entry_id = entry.id
          and reversal.project_id = operation.project_id
          and reversal.occurred_on <= new.period_end
      )
  )
  from sbuild_private.client_operations operation
  where operation.id = new.operation_id
  on conflict (project_id, period_start, period_end) do nothing;
  return new;
end;
$$;
revoke execute on function sbuild_private.freeze_client_report_balance() from public, anon, authenticated, service_role;

create trigger freeze_client_report_balance after insert on sbuild_private.client_operation_publications
  for each row execute function sbuild_private.freeze_client_report_balance();

create function public.sbuild_client_report_financial_balance(project uuid, start_day date, end_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read the report balance';
  end if;
  return (
    select balance.totals from sbuild_private.client_report_balances balance
    where balance.project_id = project and balance.period_start = start_day and balance.period_end = end_day
  );
end;
$$;
revoke execute on function public.sbuild_client_report_financial_balance(uuid,date,date) from public, anon, service_role;
grant execute on function public.sbuild_client_report_financial_balance(uuid,date,date) to authenticated;

commit;
