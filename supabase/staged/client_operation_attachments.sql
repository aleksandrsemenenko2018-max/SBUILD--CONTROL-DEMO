-- Apply after client operation publication and legacy approved charges.
begin;

create table sbuild_private.client_operation_charges (
  charge_id uuid primary key,
  operation_id uuid not null references sbuild_private.client_operation_publications(operation_id),
  charge_date date not null,
  kind text not null,
  description text not null,
  subtotal bigint not null
);
create index client_operation_charges_operation_idx on sbuild_private.client_operation_charges(operation_id);

create table sbuild_private.client_operation_receipts (
  receipt_id uuid primary key,
  operation_id uuid not null references sbuild_private.client_operation_publications(operation_id),
  receipt_date date not null,
  source_path text not null unique,
  reviewed_png bytea not null check (octet_length(reviewed_png) between 57 and 524288)
);
create index client_operation_receipts_operation_idx on sbuild_private.client_operation_receipts(operation_id);

alter table sbuild_private.client_operation_charges enable row level security;
alter table sbuild_private.client_operation_receipts enable row level security;
revoke all on sbuild_private.client_operation_charges, sbuild_private.client_operation_receipts
from public, anon, authenticated, service_role;

create function public.sbuild_publish_client_operation(
  operation uuid, start_day date, end_day date, charge_ids uuid[], p_receipts jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  target_project uuid;
  cutoff date;
  found_charges integer;
  receipt jsonb;
  receipt_id uuid;
  source record;
  encoded text;
  png bytea;
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must publish the operation';
  end if;
  if cardinality(charge_ids) is null or cardinality(charge_ids) > 100
    or jsonb_typeof(p_receipts) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Explicit charge and receipt selections are required';
  end if;
  if jsonb_array_length(p_receipts) > 4 or octet_length(p_receipts::text) > 2800000 then
    raise invalid_parameter_value using message = 'At most four reviewed receipts can be published';
  end if;
  -- Reserve publication before copying sources. A validation or uniqueness failure rolls
  -- the whole statement back, including the reservation. A replay never changes a publication.
  if not public.sbuild_publish_client_operation(operation, start_day, end_day) then
    return false;
  end if;
  select o.project_id, c.start_day into strict target_project, cutoff
  from sbuild_private.client_operations o
  join sbuild_private.client_operation_cutovers c on c.project_id = o.project_id
  where o.id = operation;

  with selected_charges as materialized (
    select c.id, c.charge_date, c.kind, c.description, c.amount_cents
    from public.sbuild_client_report_charges c
    where c.id = any(charge_ids) and c.project_id = target_project and c.revoked_at is null
      and c.charge_date between greatest(start_day, cutoff) and end_day
    order by c.id for update
  )
  insert into sbuild_private.client_operation_charges
    (charge_id, operation_id, charge_date, kind, description, subtotal)
  select id, operation, charge_date, kind, description, amount_cents from selected_charges
  order by id;
  get diagnostics found_charges = row_count;
  if found_charges <> cardinality(charge_ids) then
    raise check_violation using message = 'Only unique approved charges in this project and period can be published';
  end if;

  for receipt in select value from jsonb_array_elements(p_receipts) order by value ->> 'receipt_id' loop
    if jsonb_typeof(receipt) is distinct from 'object' then
      raise invalid_parameter_value using message = 'Select a receipt and a reviewed PNG';
    end if;
    if receipt - 'receipt_id' - 'image_base64' <> '{}'::jsonb
      or jsonb_typeof(receipt -> 'receipt_id') is distinct from 'string'
      or jsonb_typeof(receipt -> 'image_base64') is distinct from 'string'
      or (receipt ->> 'receipt_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise invalid_parameter_value using message = 'Select a receipt and a reviewed PNG';
    end if;
    receipt_id := (receipt ->> 'receipt_id')::uuid;
    encoded := receipt ->> 'image_base64';
    if length(encoded) not between 76 and 699052 or length(encoded) % 4 <> 0
      or encoded !~ '^[A-Za-z0-9+/]+={0,2}$' then
      raise invalid_parameter_value using message = 'Reviewed receipts require PNG Base64 up to 512 KiB';
    end if;
    png := decode(encoded, 'base64');
    if octet_length(png) not between 57 and 524288 then
      raise invalid_parameter_value using message = 'Reviewed receipts require PNG up to 512 KiB';
    end if;
    if substring(png from 1 for 16) <> decode('89504e470d0a1a0a0000000d49484452', 'hex')
      or substring(png from octet_length(png) - 11 for 12) <> decode('0000000049454e44ae426082', 'hex')
      or get_byte(png, 16) <> 0 or get_byte(png, 17) <> 0
      or get_byte(png, 20) <> 0 or get_byte(png, 21) <> 0
      or get_byte(png, 18) * 256 + get_byte(png, 19) not between 1 and 1600
      or get_byte(png, 22) * 256 + get_byte(png, 23) not between 1 and 1600 then
      raise invalid_parameter_value using message = 'Reviewed receipts require a PNG raster up to 1600 × 1600';
    end if;

    select e.incurred_on, e.receipt_path into source
    from public.sbuild_expenses e
    where e.id = receipt_id and e.project_id = target_project
      and e.incurred_on between greatest(start_day, cutoff) and end_day
      and left(e.receipt_path, 37) = target_project::text || '/'
      and substring(e.receipt_path from 38) ~* '^[a-z0-9][a-z0-9._-]*[.](jpe?g|png|webp)$'
    for update;
    if not found then
      raise check_violation using message = 'Only a same-project private receipt in the selected period can be published';
    end if;
    insert into sbuild_private.client_operation_receipts
      (receipt_id, operation_id, receipt_date, source_path, reviewed_png)
    values (receipt_id, operation, source.incurred_on, source.receipt_path, png);
  end loop;
  return true;
end;
$$;

create function public.sbuild_client_operation_charges(project uuid, start_day date, end_day date)
returns table(operation_id uuid, charge_date date, kind text, description text, subtotal text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must read published operation charges';
  end if;
  return query
    select c.operation_id, c.charge_date, c.kind, c.description, c.subtotal::text
    from sbuild_private.client_operation_charges c
    join sbuild_private.client_operation_publications p on p.operation_id = c.operation_id
    join sbuild_private.client_operations o on o.id = p.operation_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
    order by c.charge_date, c.charge_id;
end;
$$;

create function public.sbuild_client_operation_receipt_candidates(project uuid, start_day date, end_day date)
returns table(receipt_id uuid, receipt_date date, storage_path text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An active project owner must review receipt candidates';
  end if;
  if start_day is null or end_day is null or not isfinite(start_day) or not isfinite(end_day)
    or end_day < start_day or end_day > timezone('Europe/Kyiv', statement_timestamp())::date then
    raise invalid_parameter_value using message = 'Provide a valid publication period';
  end if;
  return query
    select e.id, e.incurred_on, e.receipt_path
    from public.sbuild_expenses e
    join sbuild_private.client_operation_cutovers cutoff on cutoff.project_id = e.project_id
    where e.project_id = project and e.incurred_on between greatest(start_day, cutoff.start_day) and end_day
      and left(e.receipt_path, 37) = project::text || '/'
      and substring(e.receipt_path from 38) ~* '^[a-z0-9][a-z0-9._-]*[.](jpe?g|png|webp)$'
      and not exists (select 1 from sbuild_private.client_operation_receipts published
        where published.receipt_id = e.id or published.source_path = e.receipt_path)
    order by e.incurred_on, e.id
    limit 100;
end;
$$;

create function public.sbuild_client_operation_receipts(project uuid, start_day date, end_day date)
returns table(operation_id uuid, receipt_date date, image_base64 text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must read reviewed publication receipts';
  end if;
  return query
    select r.operation_id, r.receipt_date, replace(encode(r.reviewed_png, 'base64'), chr(10),'')
    from sbuild_private.client_operation_receipts r
    join sbuild_private.client_operation_publications p on p.operation_id = r.operation_id
    join sbuild_private.client_operations o on o.id = p.operation_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
    order by r.receipt_date, r.receipt_id;
end;
$$;

revoke execute on function public.sbuild_publish_client_operation(uuid,date,date,uuid[],jsonb),
  public.sbuild_client_operation_charges(uuid,date,date), public.sbuild_client_operation_receipts(uuid,date,date),
  public.sbuild_client_operation_receipt_candidates(uuid,date,date)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_publish_client_operation(uuid,date,date,uuid[],jsonb),
  public.sbuild_client_operation_charges(uuid,date,date), public.sbuild_client_operation_receipts(uuid,date,date),
  public.sbuild_client_operation_receipt_candidates(uuid,date,date)
  to authenticated;

commit;
