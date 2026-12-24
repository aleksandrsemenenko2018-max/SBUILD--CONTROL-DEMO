-- Apply after service_visit_rates.sql. Preparation does not create a payroll or client ledger entry.
begin;

create table public.sbuild_service_visit_recognition_preparations (
  visit_id uuid primary key references public.sbuild_service_visit_quote_acceptances(visit_id),
  prepared_by uuid not null references public.sbuild_profiles(user_id),
  prepared_at timestamptz not null default statement_timestamp()
);

alter table public.sbuild_service_visit_recognition_preparations enable row level security;
revoke all on public.sbuild_service_visit_recognition_preparations
  from public, anon, authenticated, service_role;
grant select on public.sbuild_service_visit_recognition_preparations to authenticated;
create policy service_recognition_owner_read on public.sbuild_service_visit_recognition_preparations
  for select to authenticated using ((select sbuild_private.is_owner()) and exists (
    select 1 from public.sbuild_service_visits visit where visit.id = visit_id
  ));

-- The accepted quote is already immutable under the service rate contract.
create view public.sbuild_service_visit_recognition with (security_invoker = true) as
select preparation.visit_id, acceptance.quote_id, visit.project_id, visit.specialist_id,
  quote.currency, quote.worker_minor, quote.client_minor, visit.closed_at as visit_completed_at,
  acceptance.accepted_at as quote_accepted_at, preparation.prepared_by, preparation.prepared_at
from public.sbuild_service_visit_recognition_preparations preparation
join public.sbuild_service_visits visit on visit.id = preparation.visit_id
join public.sbuild_service_visit_quote_acceptances acceptance on acceptance.visit_id = visit.id
join public.sbuild_service_visit_quotes quote on quote.id = acceptance.quote_id and quote.visit_id = visit.id
where visit.status = 'completed';

revoke all on public.sbuild_service_visit_recognition from public, anon, authenticated, service_role;
grant select on public.sbuild_service_visit_recognition to authenticated;

create function public.sbuild_prepare_service_visit_recognition(p_visit_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  visit public.sbuild_service_visits%rowtype;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must prepare service visit amounts';
  end if;
  select * into visit from public.sbuild_service_visits
    where id = p_visit_id and sbuild_private.can_access_project(project_id) for update;
  if not found then
    raise insufficient_privilege using message = 'The service visit is unavailable';
  end if;
  if visit.status <> 'completed' or not exists (
    select 1 from public.sbuild_service_visit_quote_acceptances where visit_id = visit.id
  ) then
    raise check_violation using message = 'Prepare amounts only for a completed visit with an accepted quote';
  end if;
  insert into public.sbuild_service_visit_recognition_preparations(visit_id, prepared_by)
  values (visit.id, actor) on conflict (visit_id) do nothing;
  return visit.id;
end;
$$;

create function public.sbuild_service_worker_recognition(p_project_id uuid)
returns table(visit_id uuid, quote_id uuid, currency text, worker_minor bigint, prepared_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
begin
  if actor is null or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Service amounts for this project are unavailable';
  end if;
  return query
    select source.visit_id, source.quote_id, source.currency, source.worker_minor, source.prepared_at
    from public.sbuild_service_visit_recognition source
    where source.project_id = p_project_id and source.specialist_id = actor
    order by source.prepared_at, source.visit_id;
end;
$$;

revoke execute on function public.sbuild_prepare_service_visit_recognition(uuid),
  public.sbuild_service_worker_recognition(uuid) from public, anon, authenticated, service_role;
grant execute on function public.sbuild_prepare_service_visit_recognition(uuid),
  public.sbuild_service_worker_recognition(uuid) to authenticated;

commit;
