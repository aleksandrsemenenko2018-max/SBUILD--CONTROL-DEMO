-- Apply after material_shipments.sql. Existing shipment names remain snapshots.
begin;
create table public.sbuild_project_suppliers (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  name text not null check (char_length(name) between 1 and 160),
  archived boolean not null,
  revision integer not null check (revision > 0),
  unique (id, project_id)
);
create index on public.sbuild_project_suppliers(project_id, archived, name, id);
create table public.sbuild_project_supplier_revisions (
  operation_id uuid primary key,
  supplier_id uuid not null,
  project_id uuid not null,
  revision integer not null,
  name text not null,
  archived boolean not null,
  recorded_by uuid not null references public.sbuild_profiles(user_id),
  recorded_at timestamptz not null default statement_timestamp(),
  foreign key (supplier_id, project_id) references public.sbuild_project_suppliers(id, project_id),
  unique (supplier_id, revision)
);
alter table public.sbuild_project_suppliers enable row level security;
alter table public.sbuild_project_supplier_revisions enable row level security;
revoke all on public.sbuild_project_suppliers, public.sbuild_project_supplier_revisions
  from public, anon, authenticated, service_role;
alter table public.sbuild_material_shipments
  add column supplier_id uuid,
  add foreign key (supplier_id, project_id) references public.sbuild_project_suppliers(id, project_id);

create function public.sbuild_project_supplier_directory(p_project_id uuid)
returns table(supplier_id uuid, name text, archived boolean, revision integer)
language plpgsql stable security definer set search_path = '' as $$
declare owner_access boolean := sbuild_private.is_owner() is true;
begin
  if sbuild_private.can_access_project(p_project_id) is distinct from true
     or sbuild_private.can_manage_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  return query select supplier.id, supplier.name, supplier.archived, supplier.revision
     from public.sbuild_project_suppliers supplier
     where supplier.project_id = p_project_id and (owner_access or not supplier.archived)
     order by supplier.name, supplier.id;
end;
$$;

create function public.sbuild_save_project_supplier(
  p_project_id uuid, p_supplier_id uuid, p_expected_revision integer, p_operation_id uuid,
  p_name text, p_archived boolean
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  supplier_name text := btrim(p_name, E' \r\n\t');
  previous public.sbuild_project_supplier_revisions%rowtype;
  current_revision integer;
begin
  if sbuild_private.is_owner() is distinct from true
     or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  if p_supplier_id is null or p_operation_id is null or p_expected_revision is null
     or p_expected_revision < 0 or p_archived is null
     or (char_length(supplier_name) between 1 and 160) is distinct from true then
    raise check_violation;
  end if;
  perform 1 from public.sbuild_projects where id = p_project_id for no key update;
  if not found then raise insufficient_privilege; end if;
  select * into previous from public.sbuild_project_supplier_revisions where operation_id = p_operation_id;
  if found then
    if (previous.project_id, previous.supplier_id, previous.revision - 1, previous.name, previous.archived, previous.recorded_by)
       is distinct from (p_project_id, p_supplier_id, p_expected_revision, supplier_name, p_archived, actor) then
      raise unique_violation;
    end if;
    return previous.revision;
  end if;
  select supplier.revision into current_revision from public.sbuild_project_suppliers supplier
     where supplier.id = p_supplier_id and supplier.project_id = p_project_id;
  if coalesce(current_revision, 0) <> p_expected_revision then raise serialization_failure; end if;
  current_revision := p_expected_revision + 1;
  if p_expected_revision = 0 then
    insert into public.sbuild_project_suppliers(id, project_id, name, archived, revision)
      values (p_supplier_id, p_project_id, supplier_name, p_archived, current_revision);
  else
    update public.sbuild_project_suppliers
      set name = supplier_name, archived = p_archived, revision = current_revision
      where id = p_supplier_id and project_id = p_project_id;
  end if;
  insert into public.sbuild_project_supplier_revisions(
    operation_id, supplier_id, project_id, revision, name, archived, recorded_by
  ) values (p_operation_id, p_supplier_id, p_project_id, current_revision, supplier_name, p_archived, actor);
  return current_revision;
end;
$$;

create function public.sbuild_create_material_shipment_from_supplier(
  p_id uuid, p_request_id uuid, p_supplier_id uuid, p_delivery_on date, p_priority text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  request public.sbuild_material_requests%rowtype;
  saved public.sbuild_material_shipments%rowtype;
  picked_name text;
begin
  select * into request from public.sbuild_material_requests where id = p_request_id for share;
  if not found or sbuild_private.can_manage_material_shipment(request.project_id, p_request_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  if request.status not in ('approved', 'ordered', 'delivered') then
    raise check_violation using message = 'The material request must be approved first';
  end if;
  if p_id is null or p_supplier_id is null then raise check_violation; end if;
  -- Serialize retries before reading current supplier state. Old shipment copies survive archiving.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shipment-supplier:' || p_id::text, 0));
  select * into saved from public.sbuild_material_shipments where id = p_id;
  if not found then
    select supplier.name into picked_name from public.sbuild_project_suppliers supplier
      where supplier.id = p_supplier_id and supplier.project_id = request.project_id and not supplier.archived for share;
    if not found then raise insufficient_privilege; end if;
    insert into public.sbuild_material_shipments(
      id, request_id, project_id, supplier_id, supplier_name, delivery_on, priority, created_by
    ) values (
      p_id, p_request_id, request.project_id, p_supplier_id, picked_name, p_delivery_on, p_priority, actor
    ) on conflict (id) do nothing;
    if found then
      insert into public.sbuild_material_shipment_events(shipment_id, revision, status, actor_id)
        values (p_id, 0, 'planned', actor);
    end if;
    select * into strict saved from public.sbuild_material_shipments where id = p_id;
  end if;
  if (saved.request_id, saved.supplier_id, saved.delivery_on, saved.priority, saved.created_by)
     is distinct from (p_request_id, p_supplier_id, p_delivery_on, p_priority, actor) then
    raise unique_violation;
  end if;
  return p_id;
end;
$$;

revoke execute on function public.sbuild_project_supplier_directory(uuid),
  public.sbuild_save_project_supplier(uuid, uuid, integer, uuid, text, boolean),
  public.sbuild_create_material_shipment_from_supplier(uuid, uuid, uuid, date, text)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_project_supplier_directory(uuid),
  public.sbuild_save_project_supplier(uuid, uuid, integer, uuid, text, boolean),
  public.sbuild_create_material_shipment_from_supplier(uuid, uuid, uuid, date, text) to authenticated;
notify pgrst, 'reload schema';
commit;
