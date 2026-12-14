-- Apply after project_finance_ledger.sql. Confirmed forecasts never write to that ledger.
begin;

create table public.sbuild_project_transport_forecasts (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  planned_on date not null check (isfinite(planned_on)),
  amount_cents bigint not null check (amount_cents between 1 and 100000000000000),
  description text not null check (char_length(btrim(description)) between 1 and 240),
  confirmed_by uuid not null references public.sbuild_profiles(user_id),
  confirmed_at timestamptz not null default statement_timestamp()
);
create table public.sbuild_transport_forecast_matches (
  ledger_id uuid primary key references public.sbuild_project_finance_ledger(id),
  forecast_id uuid not null references public.sbuild_project_transport_forecasts(id),
  matched_by uuid not null references public.sbuild_profiles(user_id),
  matched_at timestamptz not null default statement_timestamp()
);
create index transport_forecast_matches_forecast_idx on public.sbuild_transport_forecast_matches(forecast_id);
alter table public.sbuild_project_transport_forecasts enable row level security;
alter table public.sbuild_transport_forecast_matches enable row level security;
revoke all on public.sbuild_project_transport_forecasts, public.sbuild_transport_forecast_matches
  from public, anon, authenticated, service_role;
grant select on public.sbuild_project_transport_forecasts, public.sbuild_transport_forecast_matches to authenticated;
create policy transport_forecast_owner_read on public.sbuild_project_transport_forecasts
  for select to authenticated using (
    (select sbuild_private.is_finance_owner()) and sbuild_private.can_access_project(project_id)
  );
create policy transport_forecast_match_owner_read on public.sbuild_transport_forecast_matches
  for select to authenticated using (exists (
    select 1 from public.sbuild_project_transport_forecasts forecast where forecast.id = forecast_id
  ));

create function public.sbuild_confirm_transport_forecast(
  p_id uuid,p_project_id uuid,p_planned_on date,p_amount_cents bigint,p_description text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  saved public.sbuild_project_transport_forecasts%rowtype;
begin
  if actor is null or sbuild_private.is_finance_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  insert into public.sbuild_project_transport_forecasts(id,project_id,planned_on,amount_cents,description,confirmed_by)
  values (p_id,p_project_id,p_planned_on,p_amount_cents,btrim(p_description),actor) on conflict (id) do nothing;
  select * into strict saved from public.sbuild_project_transport_forecasts where id = p_id;
  if (saved.project_id,saved.planned_on,saved.amount_cents,saved.description,saved.confirmed_by)
    is distinct from (p_project_id,p_planned_on,p_amount_cents,btrim(p_description),actor) then
    raise unique_violation using message = 'Forecast ID reused with different terms';
  end if;
  return saved.id;
end;
$$;

create function public.sbuild_match_transport_forecast(p_forecast_id uuid,p_ledger_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  project uuid;
  saved uuid;
begin
  select project_id into project from public.sbuild_project_transport_forecasts where id = p_forecast_id;
  if actor is null or not found or sbuild_private.is_finance_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege;
  end if;
  if not exists (select 1 from public.sbuild_project_finance_history
    where id = p_ledger_id and kind = 'transport_expense' and project_id = project and not reversed) then
    raise check_violation using message = 'Select an actual unreversed transport expense for this project';
  end if;
  insert into public.sbuild_transport_forecast_matches(ledger_id,forecast_id,matched_by)
  values (p_ledger_id,p_forecast_id,actor) on conflict (ledger_id) do nothing;
  select forecast_id into strict saved from public.sbuild_transport_forecast_matches where ledger_id = p_ledger_id;
  if saved <> p_forecast_id then raise unique_violation using message = 'Actual expense already matched'; end if;
  return p_ledger_id;
end;
$$;

create view public.sbuild_project_transport_reconciliation with (security_invoker = true) as
select forecast.id, forecast.project_id,forecast.planned_on,forecast.description,
  forecast.amount_cents::text as planned_cents, actual.amount::text as actual_cents,
  (forecast.amount_cents - actual.amount)::text as remaining_cents
from public.sbuild_project_transport_forecasts forecast
cross join lateral (
  select coalesce(sum(entry.amount_cents),0) as amount from public.sbuild_transport_forecast_matches match
    join public.sbuild_project_finance_history entry on entry.id = match.ledger_id and not entry.reversed
    where match.forecast_id = forecast.id
) actual;
revoke all on public.sbuild_project_transport_reconciliation from public, anon, authenticated, service_role;
grant select on public.sbuild_project_transport_reconciliation to authenticated;
revoke execute on function public.sbuild_confirm_transport_forecast(uuid,uuid,date,bigint,text),
  public.sbuild_match_transport_forecast(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.sbuild_confirm_transport_forecast(uuid,uuid,date,bigint,text),
  public.sbuild_match_transport_forecast(uuid,uuid) to authenticated;

commit;
