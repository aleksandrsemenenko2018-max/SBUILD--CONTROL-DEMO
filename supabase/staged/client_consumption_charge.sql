begin;
create table sbuild_private.client_consumption_charge_links (
  actor_id uuid not null,
  operation_id uuid not null,
  charge_id uuid not null unique references public.sbuild_client_report_charges(id),
  zone_id uuid not null references public.sbuild_zones(id),
  quantity numeric not null,
  unit text not null,
  client_unit_price_cents bigint not null,
  cost_cents bigint not null,
  primary key (actor_id,operation_id),
  foreign key (actor_id,operation_id) references public.sbuild_material_worker_settlements(actor_id,operation_id)
);
alter table sbuild_private.client_consumption_charge_links enable row level security;
revoke all on sbuild_private.client_consumption_charge_links from public,anon,authenticated,service_role;

create view sbuild_private.billable_consumption as
select s.actor_id,s.operation_id,i.project_id,i.zone_id,i.material_name,i.unit,s.quantity,
  (s.recorded_at at time zone 'Europe/Kyiv')::date as charge_date,
  round(s.quantity * m.purchase_price * 100) as cost
from public.sbuild_material_worker_settlements s
join public.sbuild_material_worker_issues i on i.movement_id = s.issue_id
join public.sbuild_inventory_movements m on m.id = i.movement_id and m.project_id = i.project_id
join sbuild_private.client_operation_cutovers cutoff on cutoff.project_id=i.project_id
  and (s.recorded_at at time zone 'Europe/Kyiv')::date>=cutoff.start_day
where s.kind = 'consume' and m.kind = 'issue' and m.purchase_price > 0
  and m.purchase_price < 'Infinity'::numeric
  and s.quantity <= 100000000 and s.quantity = round(s.quantity,3)
  and char_length(btrim(i.unit)) between 1 and 24
  and char_length(btrim(i.material_name)) between 1 and 200
  and round(s.quantity * m.purchase_price * 100) between 0 and 100000000000000;
revoke all on sbuild_private.billable_consumption from public,anon,authenticated,service_role;

create function public.sbuild_consumption_charge_candidates(p_project_id uuid,p_from date,p_to date)
returns table(actor_id uuid,operation_id uuid,charge_date date,zone_label text,material text,quantity numeric,unit text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to < p_from then
    raise invalid_parameter_value;
  end if;
  return query
  select c.actor_id,c.operation_id,c.charge_date,z.name::text,c.material_name,c.quantity,c.unit
  from sbuild_private.billable_consumption c
  join public.sbuild_zones z on z.id = c.zone_id and z.project_id = c.project_id
  where c.project_id = p_project_id and c.charge_date between p_from and p_to
    and not exists (select 1 from sbuild_private.client_consumption_charge_links l
      where (l.actor_id,l.operation_id) = (c.actor_id,c.operation_id))
  order by c.charge_date,c.actor_id,c.operation_id limit 100;
end
$$;

create function public.sbuild_confirm_consumption_client_charge(
  p_project_id uuid,p_actor_id uuid,p_operation_id uuid,p_charge_id uuid,
  p_client_unit_price_cents bigint,p_confirm boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  source record;
  link sbuild_private.client_consumption_charge_links%rowtype;
  charged numeric;
begin
  if auth.uid() is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  if p_confirm is distinct from true or p_charge_id is null or p_client_unit_price_cents is null
    or p_client_unit_price_cents not between 1 and 100000000000000 then
    raise check_violation using message = 'Confirm an explicit positive client unit price';
  end if;
  select c.* into source from sbuild_private.billable_consumption c
  join public.sbuild_material_worker_settlements s using (actor_id,operation_id)
  where c.project_id = p_project_id and (c.actor_id,c.operation_id) = (p_actor_id,p_operation_id)
  for update of s;
  if not found then raise check_violation using message = 'Eligible priced worker consumption is required'; end if;
  select l.* into link from sbuild_private.client_consumption_charge_links l
  where (l.actor_id,l.operation_id) = (p_actor_id,p_operation_id);
  if found then
    if (link.charge_id,link.client_unit_price_cents) = (p_charge_id,p_client_unit_price_cents) then return p_charge_id; end if;
    raise unique_violation using message = 'Consumption is already linked to a client charge';
  end if;
  charged := round(source.quantity * p_client_unit_price_cents);
  if charged not between 1 and 100000000000000 then raise check_violation; end if;
  insert into public.sbuild_client_report_charges
    (id,project_id,charge_date,kind,description,amount_cents,unit,quantity,unit_price_cents)
  values(p_charge_id,p_project_id,source.charge_date,'material',source.material_name,charged::bigint,
    btrim(source.unit),trim_scale(source.quantity),p_client_unit_price_cents);
  insert into sbuild_private.client_consumption_charge_links
    (actor_id,operation_id,charge_id,zone_id,quantity,unit,client_unit_price_cents,cost_cents)
  values (p_actor_id,p_operation_id,p_charge_id,source.zone_id,source.quantity,source.unit,
    p_client_unit_price_cents,source.cost::bigint);
  return p_charge_id;
end
$$;

create function public.sbuild_published_consumption_margin(p_project_id uuid,p_start date,p_end date)
returns table(charge_id uuid,charged_cents text,cost_cents text,margin_cents text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  return query
  select c.charge_id,c.subtotal::text,l.cost_cents::text,(c.subtotal - l.cost_cents)::text
  from sbuild_private.client_operation_charges c
  join sbuild_private.client_consumption_charge_links l on l.charge_id = c.charge_id
  join sbuild_private.client_operation_publications p on p.operation_id = c.operation_id
  join sbuild_private.client_operations o on o.id = p.operation_id
  where o.project_id = p_project_id and (p.period_start,p.period_end) = (p_start,p_end)
  order by c.charge_id;
end
$$;

revoke execute on function public.sbuild_consumption_charge_candidates(uuid,date,date),
  public.sbuild_confirm_consumption_client_charge(uuid,uuid,uuid,uuid,bigint,boolean),
  public.sbuild_published_consumption_margin(uuid,date,date) from public,anon,service_role;
grant execute on function public.sbuild_consumption_charge_candidates(uuid,date,date),
  public.sbuild_confirm_consumption_client_charge(uuid,uuid,uuid,uuid,bigint,boolean),
  public.sbuild_published_consumption_margin(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
commit;
