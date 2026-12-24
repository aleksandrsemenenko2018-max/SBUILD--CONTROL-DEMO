-- Apply after service_visits.sql. Amounts here are quotes, independent of ledgers.
begin;

create table public.sbuild_service_rate_versions (
  id uuid primary key,
  version bigint generated always as identity,
  project_id uuid not null references public.sbuild_service_projects(project_id),
  currency text not null check (currency in ('UAH', 'USD', 'EUR', 'PLN')),
  worker_minor bigint not null check (worker_minor between 0 and 100000000000000),
  client_minor bigint not null check (client_minor between 0 and 100000000000000),
  created_by uuid not null references public.sbuild_profiles(user_id),
  created_at timestamptz not null default statement_timestamp()
);
create index service_rate_versions_project_idx
  on public.sbuild_service_rate_versions(project_id, currency, version desc);

create table public.sbuild_service_visit_quotes (
  id uuid primary key,
  revision bigint generated always as identity,
  visit_id uuid not null references public.sbuild_service_visits(id),
  rate_version_id uuid not null references public.sbuild_service_rate_versions(id),
  currency text not null check (currency in ('UAH', 'USD', 'EUR', 'PLN')),
  worker_minor bigint not null check (worker_minor between 0 and 100000000000000),
  client_minor bigint not null check (client_minor between 0 and 100000000000000),
  worker_overridden boolean not null,
  client_overridden boolean not null,
  note text check (char_length(note) between 1 and 500),
  created_by uuid not null references public.sbuild_profiles(user_id),
  created_at timestamptz not null default statement_timestamp(),
  unique (visit_id, id),
  check ((not worker_overridden and not client_overridden) or note is not null)
);
create index service_visit_quotes_revision_idx on public.sbuild_service_visit_quotes(visit_id, revision desc);

create table public.sbuild_service_visit_quote_acceptances (
  visit_id uuid primary key,
  quote_id uuid not null,
  accepted_by uuid not null references public.sbuild_profiles(user_id),
  accepted_at timestamptz not null default statement_timestamp(),
  foreign key (visit_id, quote_id) references public.sbuild_service_visit_quotes(visit_id, id)
);

alter table public.sbuild_service_rate_versions enable row level security;
alter table public.sbuild_service_visit_quotes enable row level security;
alter table public.sbuild_service_visit_quote_acceptances enable row level security;
revoke all on public.sbuild_service_rate_versions, public.sbuild_service_visit_quotes,
  public.sbuild_service_visit_quote_acceptances from public, anon, authenticated, service_role;
grant select on public.sbuild_service_rate_versions, public.sbuild_service_visit_quotes,
  public.sbuild_service_visit_quote_acceptances to authenticated;

create policy service_rate_versions_owner_read on public.sbuild_service_rate_versions for select to authenticated
  using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));
create policy service_visit_quotes_owner_read on public.sbuild_service_visit_quotes for select to authenticated
  using ((select sbuild_private.is_owner()) and exists (
    select 1 from public.sbuild_service_visits visit where visit.id = visit_id
  ));
create policy service_visit_quote_acceptances_owner_read on public.sbuild_service_visit_quote_acceptances
  for select to authenticated using ((select sbuild_private.is_owner()) and exists (
    select 1 from public.sbuild_service_visit_quotes quote where quote.id = quote_id
  ));

create function public.sbuild_record_service_rate_version(
  p_rate_version_id uuid, p_project_id uuid, p_currency text, p_worker_minor bigint, p_client_minor bigint
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  saved public.sbuild_service_rate_versions%rowtype;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'An active project owner must configure service rates';
  end if;
  if p_rate_version_id is null or p_currency is null or p_currency not in ('UAH', 'USD', 'EUR', 'PLN')
    or p_worker_minor is null or p_worker_minor not between 0 and 100000000000000
    or p_client_minor is null or p_client_minor not between 0 and 100000000000000 then
    raise invalid_parameter_value using message = 'Provide a supported currency and exact minor-unit amounts';
  end if;
  if not exists (select 1 from public.sbuild_service_projects where project_id = p_project_id) then
    raise check_violation using message = 'Enable service for the project before setting rates';
  end if;
  insert into public.sbuild_service_rate_versions(id, project_id, currency, worker_minor, client_minor, created_by)
  values (p_rate_version_id, p_project_id, p_currency, p_worker_minor, p_client_minor, actor)
    on conflict (id) do nothing;
  select * into strict saved from public.sbuild_service_rate_versions where id = p_rate_version_id;
  if (saved.project_id, saved.currency, saved.worker_minor, saved.client_minor, saved.created_by)
    is distinct from (p_project_id, p_currency, p_worker_minor, p_client_minor, actor) then
    raise unique_violation using message = 'This rate version ID is already used with different terms';
  end if;
  return saved.id;
end;
$$;

create function public.sbuild_quote_service_visit(
  p_quote_id uuid, p_visit_id uuid, p_rate_version_id uuid,
  p_worker_minor bigint default null, p_client_minor bigint default null, p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  visit public.sbuild_service_visits%rowtype;
  rate public.sbuild_service_rate_versions%rowtype;
  saved public.sbuild_service_visit_quotes%rowtype;
  note_value text := nullif(btrim(p_note), '');
begin
  if actor is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An active project owner must quote the service visit';
  end if;
  select * into visit from public.sbuild_service_visits
    where id = p_visit_id and sbuild_private.can_access_project(project_id) for update;
  if not found then raise insufficient_privilege using message = 'The service visit is unavailable'; end if;
  if p_quote_id is null or p_rate_version_id is null
    or p_worker_minor is not null and p_worker_minor not between 0 and 100000000000000
    or p_client_minor is not null and p_client_minor not between 0 and 100000000000000
    or char_length(note_value) > 500
    or (p_worker_minor is not null or p_client_minor is not null) and note_value is null then
    raise invalid_parameter_value using message = 'A rate version and a reason for each override are required';
  end if;

  select * into rate from public.sbuild_service_rate_versions
    where id = p_rate_version_id and project_id = visit.project_id;
  if not found then
    raise check_violation using message = 'Select a rate version for this service project';
  end if;
  select * into saved from public.sbuild_service_visit_quotes where id = p_quote_id;
  if not found then
    if visit.status <> 'scheduled' or exists (
      select 1 from public.sbuild_service_visit_quote_acceptances where visit_id = p_visit_id
    ) then
      raise check_violation using message = 'Accepted or closed service visit quotes are immutable';
    end if;
    insert into public.sbuild_service_visit_quotes (
      id, visit_id, rate_version_id, currency, worker_minor, client_minor, worker_overridden,
      client_overridden, note, created_by
    ) values (p_quote_id, p_visit_id, rate.id, rate.currency,
      coalesce(p_worker_minor, rate.worker_minor), coalesce(p_client_minor, rate.client_minor),
      p_worker_minor is not null, p_client_minor is not null, note_value, actor)
    on conflict (id) do nothing;
    select * into strict saved from public.sbuild_service_visit_quotes where id = p_quote_id;
  end if;
  if (saved.visit_id, saved.rate_version_id, saved.worker_minor, saved.client_minor,
    saved.worker_overridden, saved.client_overridden, saved.note, saved.created_by) is distinct from
    (p_visit_id, rate.id, coalesce(p_worker_minor, rate.worker_minor), coalesce(p_client_minor, rate.client_minor),
      p_worker_minor is not null, p_client_minor is not null, note_value, actor) then
    raise unique_violation using message = 'This quote ID is already used with different terms';
  end if;
  return saved.id;
end;
$$;

create function public.sbuild_accept_service_visit_quote(p_visit_id uuid, p_quote_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  visit public.sbuild_service_visits%rowtype;
  current_quote uuid;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An active project owner must accept the service quote';
  end if;
  select * into visit from public.sbuild_service_visits
    where id = p_visit_id and sbuild_private.can_access_project(project_id) for update;
  if not found then raise insufficient_privilege using message = 'The service visit is unavailable'; end if;
  select quote_id into current_quote from public.sbuild_service_visit_quote_acceptances where visit_id = p_visit_id;
  if found and current_quote = p_quote_id then return current_quote; end if;
  if current_quote is not null or visit.status <> 'scheduled' then
    raise check_violation using message = 'Accepted or closed service visit quotes are immutable';
  end if;
  select id into current_quote from public.sbuild_service_visit_quotes
    where visit_id = p_visit_id order by revision desc limit 1;
  if p_quote_id is null or current_quote is distinct from p_quote_id then
    raise check_violation using message = 'Select the latest quote for this service visit';
  end if;
  insert into public.sbuild_service_visit_quote_acceptances(visit_id, quote_id, accepted_by)
  values (p_visit_id, p_quote_id, actor);
  return p_quote_id;
end;
$$;

revoke execute on function public.sbuild_record_service_rate_version(uuid, uuid, text, bigint, bigint),
  public.sbuild_quote_service_visit(uuid, uuid, uuid, bigint, bigint, text),
  public.sbuild_accept_service_visit_quote(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.sbuild_record_service_rate_version(uuid, uuid, text, bigint, bigint),
  public.sbuild_quote_service_visit(uuid, uuid, uuid, bigint, bigint, text),
  public.sbuild_accept_service_visit_quote(uuid, uuid) to authenticated;

commit;
