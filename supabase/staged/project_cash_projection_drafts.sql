-- Private forecast drafts are stored separately from actual ledger entries.
begin;
create table sbuild_private.project_cash_projection_drafts (
  project_id uuid not null references public.sbuild_projects(id),
  owner_id uuid not null references public.sbuild_profiles(user_id),
  revision integer not null check (revision > 0),
  opening_cents bigint not null check (opening_cents between -100000000000000 and 100000000000000),
  movements jsonb not null check (jsonb_typeof(movements)='array' and jsonb_array_length(movements)<=100),
  primary key (project_id,owner_id)
);
alter table sbuild_private.project_cash_projection_drafts enable row level security;
revoke all on sbuild_private.project_cash_projection_drafts from public,anon,authenticated;

create function public.sbuild_get_cash_projection_draft(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid := (select auth.uid()); result jsonb;
begin
  if actor is null or sbuild_private.is_finance_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message='The project forecast draft is unavailable';
  end if;
  select jsonb_build_object('revision',d.revision,'opening_cents',d.opening_cents,'movements',d.movements)
    into result from sbuild_private.project_cash_projection_drafts d
    where d.project_id=p_project_id and d.owner_id=actor;
  return result;
end;
$$;

create function public.sbuild_save_cash_projection_draft(
  p_project_id uuid,p_expected_revision integer,p_opening_cents bigint,p_movements jsonb
)
returns integer language plpgsql security definer set search_path='' as $$
declare
  actor uuid := (select auth.uid());
  saved sbuild_private.project_cash_projection_drafts%rowtype;
  line jsonb;
  cents numeric;
  with_current integer;
begin
  if actor is null or sbuild_private.is_finance_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message='The project forecast draft is unavailable';
  end if;
  if p_expected_revision is null or p_expected_revision < 0 or p_expected_revision >= 2147483647
    or p_opening_cents is null or p_opening_cents not between -100000000000000 and 100000000000000
    or jsonb_typeof(p_movements) is distinct from 'array' then
    raise check_violation using message='Invalid forecast draft';
  end if;
  if jsonb_array_length(p_movements)>100 then
    raise check_violation using message='Too many forecast movements';
  end if;
  for line in select value from jsonb_array_elements(p_movements) loop
    if jsonb_typeof(line) is distinct from 'object' then
      raise check_violation using message='Invalid forecast movement';
    end if;
    if (line - array['date','direction','amountCents'])<>'{}'::jsonb
      or jsonb_typeof(line->'date') is distinct from 'string'
      or (line->>'date') !~ '^\d{4}-\d{2}-\d{2}$'
      or coalesce(line->>'direction','') not in ('inflow','outflow')
      or jsonb_typeof(line->'amountCents') is distinct from 'number' then
      raise check_violation using message='Invalid forecast movement';
    end if;
    begin
      if not isfinite((line->>'date')::date) then
        raise check_violation using message='Invalid forecast date';
      end if;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise check_violation using message='Invalid forecast date';
    end;
    cents := (line->>'amountCents')::numeric;
    if cents<>trunc(cents) or cents not between 1 and 100000000000000 then
      raise check_violation using message='Invalid forecast amount';
    end if;
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('cash-projection:'||p_project_id::text||':'||actor::text,0));
  select * into saved from sbuild_private.project_cash_projection_drafts
    where project_id=p_project_id and owner_id=actor;
  with_current := coalesce(saved.revision,0);
  if with_current > 0 and with_current in (p_expected_revision,p_expected_revision+1)
    and saved.opening_cents=p_opening_cents and saved.movements=p_movements then
    return with_current;
  end if;
  if with_current<>p_expected_revision then
    raise serialization_failure using message='The project forecast draft has a newer version';
  end if;
  insert into sbuild_private.project_cash_projection_drafts
    (project_id,owner_id,revision,opening_cents,movements)
    values (p_project_id,actor,with_current+1,p_opening_cents,p_movements)
  on conflict (project_id,owner_id) do update
    set revision=excluded.revision,opening_cents=excluded.opening_cents,movements=excluded.movements;
  return with_current+1;
end;
$$;
revoke execute on function public.sbuild_get_cash_projection_draft(uuid),
  public.sbuild_save_cash_projection_draft(uuid,integer,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_get_cash_projection_draft(uuid),
  public.sbuild_save_cash_projection_draft(uuid,integer,bigint,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
