-- Disposable fixture from the established four-RPC estimate import contract. Never deploy this file.
begin;

create table sbuild_private.estimate_imports (
  project_id uuid not null references public.sbuild_projects(id),
  import_id uuid not null,
  latest_version integer not null check (latest_version >= 0),
  primary key (project_id, import_id)
);

create table sbuild_private.estimate_import_versions (
  project_id uuid not null,
  import_id uuid not null,
  version integer not null check (version > 0),
  operation_id uuid not null,
  title text not null check (char_length(title) between 1 and 160),
  rows jsonb not null check (jsonb_typeof(rows) = 'array'),
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (project_id, import_id, version),
  unique (project_id, import_id, operation_id),
  foreign key (project_id, import_id) references sbuild_private.estimate_imports(project_id, import_id)
);

alter table sbuild_private.estimate_imports enable row level security;
alter table sbuild_private.estimate_import_versions enable row level security;
revoke all on sbuild_private.estimate_imports, sbuild_private.estimate_import_versions
  from public, anon, authenticated, service_role;

create function sbuild_private.require_estimate_import_owner(p_project_id uuid)
returns void language plpgsql stable security invoker set search_path = '' as $$
begin
  if auth.uid() is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true
    or not exists (select 1 from public.sbuild_projects where id = p_project_id) then
    raise insufficient_privilege using message = 'Estimate drafts are unavailable for this project';
  end if;
end;
$$;

create function sbuild_private.valid_estimate_import_quantity(p_value jsonb)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select case when jsonb_typeof(p_value) = 'number'
    then (p_value #>> '{}')::numeric > 0 and (p_value #>> '{}')::numeric <= 1000000000000
    else false end;
$$;

create function sbuild_private.validate_estimate_import_rows(p_rows jsonb)
returns void language plpgsql immutable security invoker set search_path = '' as $$
declare
  r jsonb;
  b jsonb;
  pg_number numeric;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text) > 2097152 then
    raise invalid_parameter_value using message = 'Invalid estimate draft payload';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 1000 then
    raise invalid_parameter_value using message = 'Estimate draft must contain 1 to 1000 rows';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) <> 'object' then
      raise invalid_parameter_value using message = 'Invalid estimate draft row';
    end if;
    if (r - array['label','unit','quantity','kind','page','source','calculation','basis']) <> '{}'::jsonb
      or jsonb_typeof(r->'label') is distinct from 'string'
      or char_length(r->>'label') > 120 or btrim(r->>'label') = ''
      or jsonb_typeof(r->'unit') is distinct from 'string'
      or char_length(r->>'unit') > 24 or btrim(r->>'unit') = ''
      or (r->>'unit') ~ '[[:cntrl:]]'
      or not sbuild_private.valid_estimate_import_quantity(r->'quantity')
      or (r ? 'kind' and (jsonb_typeof(r->'kind') <> 'string' or (r->>'kind') not in ('','work','material')))
      or (r ? 'source' and (jsonb_typeof(r->'source') <> 'string' or char_length(r->>'source') > 2000))
      or (r ? 'calculation' and (jsonb_typeof(r->'calculation') <> 'string' or char_length(r->>'calculation') > 2000)) then
      raise invalid_parameter_value using message = 'Invalid estimate draft row';
    end if;

    if r ? 'page' and r->'page' <> 'null'::jsonb then
      if jsonb_typeof(r->'page') <> 'number' then
        raise invalid_parameter_value using message = 'Invalid estimate draft page';
      end if;
      pg_number := (r->>'page')::numeric;
      if pg_number not between 1 and 100000 or pg_number <> trunc(pg_number) then
        raise invalid_parameter_value using message = 'Invalid estimate draft page';
      end if;
    end if;

    b := r->'basis';
    if b is not null and b <> 'null'::jsonb then
      if jsonb_typeof(b) <> 'object' then
        raise invalid_parameter_value using message = 'Invalid estimate draft basis';
      end if;
      if (b - array['label','unit','quantity','description']) <> '{}'::jsonb
        or jsonb_typeof(b->'label') is distinct from 'string'
        or char_length(b->>'label') > 120 or btrim(b->>'label') = ''
        or jsonb_typeof(b->'unit') is distinct from 'string'
        or char_length(b->>'unit') > 24 or btrim(b->>'unit') = ''
        or (b->>'unit') ~ '[[:cntrl:]]'
        or not sbuild_private.valid_estimate_import_quantity(b->'quantity')
        or jsonb_typeof(b->'description') is distinct from 'string'
        or char_length(b->>'description') > 2000 then
        raise invalid_parameter_value using message = 'Invalid estimate draft basis';
      end if;
    end if;
  end loop;
end;
$$;

create function sbuild_private.estimate_import_summary(v sbuild_private.estimate_import_versions)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'import_id', v.import_id, 'project_id', v.project_id, 'version', v.version,
    'title', v.title, 'created_at', v.created_at, 'row_count', jsonb_array_length(v.rows)
  );
$$;

create function public.sbuild_save_estimate_import(p_project_id uuid, p_import_id uuid,
  p_operation_id uuid, p_expected_version integer, p_title text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v sbuild_private.estimate_import_versions%rowtype;
  current_version integer;
  normalized_title text := btrim(p_title);
begin
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  if p_import_id is null or p_operation_id is null or p_expected_version is null or p_expected_version < 0
    or normalized_title is null or char_length(normalized_title) not between 1 and 160
    or normalized_title ~ '[[:cntrl:]]' then
    raise invalid_parameter_value using message = 'Invalid estimate draft version or title';
  end if;
  perform sbuild_private.validate_estimate_import_rows(p_rows);

  insert into sbuild_private.estimate_imports(project_id, import_id, latest_version)
    values (p_project_id, p_import_id, 0) on conflict do nothing;
  select d.latest_version into strict current_version from sbuild_private.estimate_imports d
    where d.project_id = p_project_id and d.import_id = p_import_id for update;

  select * into v from sbuild_private.estimate_import_versions
    where project_id = p_project_id and import_id = p_import_id and operation_id = p_operation_id;
  if found then
    if v.created_by <> auth.uid() or v.title <> normalized_title or v.rows <> p_rows
      or v.version - 1 <> p_expected_version then
      raise invalid_parameter_value using message = 'Estimate draft retry does not match saved input';
    end if;
    return sbuild_private.estimate_import_summary(v);
  end if;
  if current_version <> p_expected_version then
    raise serialization_failure using message = 'Estimate draft has another version; reopen before saving';
  end if;

  insert into sbuild_private.estimate_import_versions(project_id, import_id, version,
    operation_id, title, rows, created_by)
    values (p_project_id, p_import_id, current_version + 1, p_operation_id, normalized_title, p_rows, auth.uid())
    returning * into v;
  update sbuild_private.estimate_imports set latest_version = v.version
    where project_id = p_project_id and import_id = p_import_id;
  return sbuild_private.estimate_import_summary(v);
end;
$$;

create function public.sbuild_list_estimate_imports(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  return (select coalesce(jsonb_agg(sbuild_private.estimate_import_summary(v)
                                   order by v.created_at desc, v.import_id), '[]'::jsonb)
    from sbuild_private.estimate_imports d
    join sbuild_private.estimate_import_versions v on (v.project_id,v.import_id,v.version) =
      (d.project_id,d.import_id,d.latest_version)
    where d.project_id = p_project_id);
end;
$$;

create function public.sbuild_get_estimate_import(p_project_id uuid, p_import_id uuid,
  p_version integer default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  return (select sbuild_private.estimate_import_summary(v) || jsonb_build_object('rows', v.rows)
    from sbuild_private.estimate_import_versions v
    join sbuild_private.estimate_imports d using (project_id, import_id)
    where v.project_id = p_project_id and v.import_id = p_import_id
      and v.version = coalesce(p_version, d.latest_version));
end;
$$;

create function public.sbuild_list_estimate_import_versions(p_project_id uuid, p_import_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  return (select coalesce(jsonb_agg(sbuild_private.estimate_import_summary(v)
                                   order by v.version desc), '[]'::jsonb)
    from sbuild_private.estimate_import_versions v
    where v.project_id = p_project_id and v.import_id = p_import_id);
end;
$$;

revoke all on function sbuild_private.require_estimate_import_owner(uuid),
  sbuild_private.valid_estimate_import_quantity(jsonb), sbuild_private.validate_estimate_import_rows(jsonb),
  sbuild_private.estimate_import_summary(sbuild_private.estimate_import_versions)
  from public, anon, authenticated, service_role;

revoke all on function public.sbuild_save_estimate_import(uuid, uuid, uuid, integer, text, jsonb),
  public.sbuild_list_estimate_imports(uuid), public.sbuild_get_estimate_import(uuid, uuid, integer),
  public.sbuild_list_estimate_import_versions(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_save_estimate_import(uuid, uuid, uuid, integer, text, jsonb),
  public.sbuild_list_estimate_imports(uuid), public.sbuild_get_estimate_import(uuid, uuid, integer),
  public.sbuild_list_estimate_import_versions(uuid, uuid) to authenticated;

commit;
