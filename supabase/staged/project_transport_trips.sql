-- Link an inter-project trip to one actual transport posting. No implicit cost allocation.
begin;

create table public.sbuild_project_transport_trips (
  ledger_entry_id uuid primary key references public.sbuild_project_finance_ledger(id),
  from_project_id uuid not null references public.sbuild_projects(id),
  to_project_id uuid not null references public.sbuild_projects(id),
  check (from_project_id <> to_project_id)
);
create index project_transport_trip_from_idx on public.sbuild_project_transport_trips(from_project_id,ledger_entry_id);
create index project_transport_trip_to_idx on public.sbuild_project_transport_trips(to_project_id,ledger_entry_id);
alter table public.sbuild_project_transport_trips enable row level security;
revoke all on public.sbuild_project_transport_trips from public,anon,authenticated,service_role;
grant select on public.sbuild_project_transport_trips to authenticated;

create policy project_transport_trip_owner_read on public.sbuild_project_transport_trips for select to authenticated using (
  (select sbuild_private.is_finance_owner())
  and sbuild_private.can_access_project(from_project_id)
  and sbuild_private.can_access_project(to_project_id)
);

create view public.sbuild_project_transport_history with (security_invoker = true) as
select trip.ledger_entry_id,trip.from_project_id,trip.to_project_id,
  history.project_id as charge_project_id,history.amount_cents,history.occurred_on,history.description,
  history.recorded_at,history.reversed
from public.sbuild_project_transport_trips trip
join public.sbuild_project_finance_history history on history.id = trip.ledger_entry_id;
revoke all on public.sbuild_project_transport_history from public,anon,authenticated,service_role;
grant select on public.sbuild_project_transport_history to authenticated;

create function public.sbuild_record_inter_project_transport(
  p_id uuid,p_from_project_id uuid,p_to_project_id uuid,p_charge_project_id uuid,
  p_amount_cents bigint,p_occurred_on date,p_description text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  details text := btrim(p_description);
begin
  if actor is null or sbuild_private.is_finance_owner() is distinct from true then
    raise insufficient_privilege using message = 'Only an active owner can record an inter-project transport expense';
  end if;
  if p_id is null or p_from_project_id is null or p_to_project_id is null or p_charge_project_id is null
    or p_from_project_id = p_to_project_id
    or p_charge_project_id not in (p_from_project_id,p_to_project_id) then
    raise invalid_parameter_value using message = 'Choose two distinct endpoints and one of them as the charged project';
  end if;
  if sbuild_private.can_access_project(p_from_project_id) is distinct from true
    or sbuild_private.can_access_project(p_to_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Both transport projects must be accessible';
  end if;

  -- Observe whether this invocation created the ledger row. Only a fresh row may
  -- acquire endpoints; an ID collision cannot reclassify a historical fuel entry.
  insert into public.sbuild_project_finance_ledger(id,project_id,kind,amount_cents,occurred_on,description,recorded_by)
    values (p_id,p_charge_project_id,'transport_expense',p_amount_cents,p_occurred_on,details,actor)
    on conflict (id) do nothing;
  if found then
    insert into public.sbuild_project_transport_trips(ledger_entry_id,from_project_id,to_project_id)
      values (p_id,p_from_project_id,p_to_project_id);
  elsif not exists (
    select 1 from public.sbuild_project_transport_trips trip
    join public.sbuild_project_finance_ledger ledger on ledger.id = trip.ledger_entry_id
    where ledger.id = p_id and ledger.kind = 'transport_expense'
      and row(trip.from_project_id,trip.to_project_id,ledger.project_id,ledger.amount_cents,
        ledger.occurred_on,ledger.description,ledger.recorded_by)
      is not distinct from row(p_from_project_id,p_to_project_id,p_charge_project_id,p_amount_cents,
        p_occurred_on,details,actor)
  ) then
    raise unique_violation using message = 'This operation ID is already used for a different finance entry';
  end if;
  return p_id;
end;
$$;
revoke execute on function public.sbuild_record_inter_project_transport(uuid,uuid,uuid,uuid,bigint,date,text)
  from public,anon,authenticated,service_role;
grant execute on function public.sbuild_record_inter_project_transport(uuid,uuid,uuid,uuid,bigint,date,text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
