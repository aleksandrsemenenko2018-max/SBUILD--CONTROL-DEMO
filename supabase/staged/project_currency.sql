-- Apply after the baseline project, profile and project-access helpers.
begin;

create table public.sbuild_project_currency_versions (
  project_id uuid not null references public.sbuild_projects(id),
  revision bigint not null check (revision > 0),
  change_id uuid not null unique,
  currency text not null check (currency in ('UAH', 'USD', 'EUR', 'PLN')),
  changed_by uuid not null references public.sbuild_profiles(user_id),
  changed_at timestamptz not null default statement_timestamp(),
  primary key (project_id, revision)
);

alter table public.sbuild_project_currency_versions enable row level security;
revoke all on public.sbuild_project_currency_versions from public, anon, authenticated, service_role;
grant select on public.sbuild_project_currency_versions to authenticated;
create policy project_currency_owner_history on public.sbuild_project_currency_versions
  for select to authenticated using (
    (select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id)
  );

create function public.sbuild_project_currency(p_project_id uuid)
returns table(currency text, revision bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.can_access_project(p_project_id) is distinct from true
    or not exists (select 1 from public.sbuild_projects where id = p_project_id) then
    raise insufficient_privilege using message = 'The currency setting for this project is unavailable';
  end if;
  return query
    select current_setting.currency, current_setting.revision
    from public.sbuild_project_currency_versions current_setting
    where current_setting.project_id = p_project_id order by current_setting.revision desc limit 1;
  if not found then return query select 'UAH'::text, 0::bigint; end if;
end;
$$;

create function public.sbuild_set_project_currency(
  p_change_id uuid, p_project_id uuid, p_currency text, p_expected_revision bigint
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  previous public.sbuild_project_currency_versions%rowtype;
  current_revision bigint;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true
    or not exists (select 1 from public.sbuild_projects where id = p_project_id) then
    raise insufficient_privilege using message = 'Only an active project owner may set its default currency';
  end if;
  if p_change_id is null or p_expected_revision is null or p_expected_revision < 0
    or p_currency is null or p_currency not in ('UAH', 'USD', 'EUR', 'PLN') then
    raise invalid_parameter_value using message = 'Choose a supported default currency and a valid revision';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sbuild:project-currency:' || p_project_id, 0));
  select * into previous from public.sbuild_project_currency_versions where change_id = p_change_id;
  if found then
    if (previous.project_id, previous.currency, previous.revision - 1, previous.changed_by)
      is distinct from (p_project_id, p_currency, p_expected_revision, actor) then
      raise unique_violation using message = 'This currency change ID is already in use';
    end if;
    return previous.revision;
  end if;
  select coalesce(max(version.revision), 0) into current_revision
    from public.sbuild_project_currency_versions version where version.project_id = p_project_id;
  if p_expected_revision <> current_revision then
    raise serialization_failure using message = 'The project currency changed; reload the latest revision';
  end if;
  insert into public.sbuild_project_currency_versions(project_id, revision, change_id, currency, changed_by)
  values (p_project_id, current_revision + 1, p_change_id, p_currency, actor);
  return current_revision + 1;
end;
$$;

revoke execute on function public.sbuild_project_currency(uuid),
  public.sbuild_set_project_currency(uuid, uuid, text, bigint) from public, anon, authenticated, service_role;
grant execute on function public.sbuild_project_currency(uuid),
  public.sbuild_set_project_currency(uuid, uuid, text, bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
