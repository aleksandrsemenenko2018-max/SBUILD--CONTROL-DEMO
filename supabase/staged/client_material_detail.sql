begin;

alter table public.sbuild_client_report_charges
  add column unit text,
  add column quantity numeric,
  add column unit_price_cents bigint,
  add constraint client_material_detail_valid check (
    (unit is null and quantity is null and unit_price_cents is null) or
    (kind = 'material' and unit is not null and char_length(btrim(unit)) between 1 and 24
      and quantity is not null and quantity > 0 and quantity <= 100000000 and scale(quantity) <= 3
      and unit_price_cents is not null and unit_price_cents between 1 and 100000000000000
      and amount_cents = round(quantity * unit_price_cents))
  );

grant insert (unit, quantity, unit_price_cents) on public.sbuild_client_report_charges to authenticated;

alter table sbuild_private.client_operation_charges
  add column unit text,
  add column quantity numeric,
  add column unit_price_cents bigint;

create function sbuild_private.freeze_client_operation_material()
returns trigger language plpgsql set search_path = '' as $$
begin
  select c.unit, c.quantity, c.unit_price_cents
    into new.unit, new.quantity, new.unit_price_cents
    from public.sbuild_client_report_charges c
    where c.id = new.charge_id;
  return new;
end;
$$;

revoke execute on function sbuild_private.freeze_client_operation_material() from public, anon, authenticated, service_role;
create trigger freeze_client_operation_material
  before insert on sbuild_private.client_operation_charges
  for each row execute function sbuild_private.freeze_client_operation_material();

create function public.sbuild_client_operation_charge_details(project uuid, start_day date, end_day date)
returns table(operation_id uuid, charge_date date, kind text, description text, subtotal text, unit text, quantity text, unit_price_cents text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read published operation charges';
  end if;
  return query
    select c.operation_id, c.charge_date, c.kind, c.description, c.subtotal::text, c.unit, c.quantity::text, c.unit_price_cents::text
    from sbuild_private.client_operation_charges c
    join sbuild_private.client_operation_publications p on p.operation_id = c.operation_id
    join sbuild_private.client_operations o on o.id = p.operation_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
    order by c.charge_date, c.charge_id;
end;
$$;

revoke execute on function public.sbuild_client_operation_charge_details(uuid,date,date)
  from public, anon, service_role;
grant execute on function public.sbuild_client_operation_charge_details(uuid,date,date)
  to authenticated;

create or replace function sbuild_private.attach_client_report_charges()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  charges jsonb;
begin
  select jsonb_agg(jsonb_build_object(
    'date', to_char(c.charge_date, 'YYYY-MM-DD'), 'kind', c.kind,
    'description', c.description, 'subtotal', c.amount_cents,
    'unit', c.unit, 'quantity', c.quantity, 'unitPriceCents', c.unit_price_cents
  ) order by c.charge_date, c.id)
  into charges from public.sbuild_client_report_charges c
  where c.project_id = new.project_id and c.revoked_at is null
    and c.charge_date between new.week_start and new.week_start + 6;

  if charges is not null then
    new.report := jsonb_set(new.report, '{charges}', charges);
  end if;
  return new;
end;
$$;

commit;
