-- Apply after material_request_estimate_links.sql and material_overrun_approval.sql.
begin;
create table sbuild_private.material_purchase_approval_uses (
    proposal_id uuid primary key references public.sbuild_material_overrun_proposals(id),
    movement_id uuid not null unique references public.sbuild_inventory_movements(id)
);
alter table sbuild_private.material_purchase_approval_uses enable row level security;
revoke all on sbuild_private.material_purchase_approval_uses from public,anon,authenticated,service_role;

-- An optional, explicit procurement ceiling; never infer purchase costs from rates charged to a customer.
create table sbuild_private.material_estimate_purchase_budgets (
 estimate_item_id uuid primary key references public.sbuild_estimate_items(id),
 project_id uuid not null references public.sbuild_projects(id),
 operation_id uuid not null unique,
 ceiling_cents bigint not null check(ceiling_cents between 0 and 9007199254740991),
 set_by uuid not null references public.sbuild_profiles(user_id),
 reason text not null check(char_length(reason) between 1 and 500),
 set_at timestamptz not null default clock_timestamp()
);
alter table sbuild_private.material_estimate_purchase_budgets enable row level security;
revoke all on sbuild_private.material_estimate_purchase_budgets from public,anon,authenticated,service_role;

create function public.sbuild_material_estimate_purchase_budget(p_project_id uuid,p_request_id uuid)
returns bigint language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or sbuild_private.is_owner() is distinct from true or
    sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 return (select b.ceiling_cents from public.sbuild_material_request_estimate_links l
  join sbuild_private.material_estimate_purchase_budgets b on b.estimate_item_id=l.estimate_item_id and b.project_id=l.project_id
  where l.request_id=p_request_id and l.project_id=p_project_id);
end $$;

create function public.sbuild_set_material_estimate_purchase_budget(p_project_id uuid,p_request_id uuid,p_operation_id uuid,
 p_ceiling_cents bigint,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 linked public.sbuild_material_request_estimate_links%rowtype;
 current_budget sbuild_private.material_estimate_purchase_budgets%rowtype;
 note text:=btrim(p_reason,E' \n\r\t');
begin
 if actor is null or sbuild_private.is_owner() is distinct from true or
    sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_operation_id is null or p_ceiling_cents is null or p_ceiling_cents not between 0 and 9007199254740991
  or note is null or char_length(note) not between 1 and 500 then raise invalid_parameter_value; end if;
 select * into linked from public.sbuild_material_request_estimate_links l
 where l.request_id=p_request_id and l.project_id=p_project_id;
 if not found then raise insufficient_privilege; end if;
 perform 1 from public.sbuild_estimate_items i where i.id=linked.estimate_item_id and i.project_id=p_project_id
   and i.zone_id=linked.zone_id and btrim(i.unit)=linked.unit and i.status::text='approved' for no key update;
 if not found then raise check_violation; end if;
 select * into current_budget from sbuild_private.material_estimate_purchase_budgets b
 where b.estimate_item_id=linked.estimate_item_id;
 if found then
   if (current_budget.operation_id,current_budget.set_by,current_budget.ceiling_cents,current_budget.reason)
     is distinct from (p_operation_id,actor,p_ceiling_cents,note) then raise unique_violation; end if;
   return p_operation_id;
 end if;
 insert into sbuild_private.material_estimate_purchase_budgets(estimate_item_id,project_id,operation_id,ceiling_cents,set_by,reason)
 values(linked.estimate_item_id,p_project_id,p_operation_id,p_ceiling_cents,actor,note);
 return p_operation_id;
end $$;

revoke all on function public.sbuild_material_estimate_purchase_budget(uuid,uuid),
 public.sbuild_set_material_estimate_purchase_budget(uuid,uuid,uuid,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_material_estimate_purchase_budget(uuid,uuid),
 public.sbuild_set_material_estimate_purchase_budget(uuid,uuid,uuid,bigint,text) to authenticated;

create or replace function public.sbuild_record_inventory_once(
    p_operation_id uuid,
    p_project_id uuid,
    p_kind text,
    p_material_name text,
    p_unit text,
    p_quantity numeric,
    p_zone_id uuid default null,
    p_request_id uuid default null,
    p_purchase_price numeric default 0,
    p_customer_price numeric default 0,
    p_destination_project uuid default null,
    p_receipt_reference text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
    actor uuid := auth.uid();
    material text := btrim(p_material_name);
    unit_name text := btrim(p_unit);
    attempt jsonb;
    existing sbuild_private.inventory_operations%rowtype;
    first_lock bigint;
    second_lock bigint;
    movement uuid;
    linked public.sbuild_material_request_estimate_links%rowtype;
    planned numeric;
    purchased numeric;
    extra_quantity numeric;
    required_cents numeric;
    purchase_budget numeric;
    spent_cents numeric;
    missing_cost boolean;
    fresh_cents numeric;
    approval uuid;
begin
    if actor is null or not sbuild_private.can_manage_project(p_project_id) then
        raise exception using errcode = '42501', message = 'No permission for this project';
    end if;
    if p_kind = 'transfer' and (p_destination_project is null or p_destination_project = p_project_id
            or not sbuild_private.can_manage_project(p_destination_project)) then
        raise exception using errcode = '42501', message = 'Destination project permission required';
    end if;
    if p_operation_id is null or p_kind is null or p_kind not in ('receipt', 'issue', 'writeoff', 'transfer')
        or material is null or length(material) not between 1 and 200
        or unit_name is null or length(unit_name) not between 1 and 30
        or p_quantity is null or p_quantity <= 0 or p_quantity > 1000000000
        or p_purchase_price is null or p_purchase_price < 0 or p_purchase_price > 1000000000
        or p_customer_price is null or p_customer_price < 0 or p_customer_price > 1000000000
        or coalesce(length(p_receipt_reference), 0) > 2048 then
        raise exception using errcode = '22023', message = 'Invalid inventory operation';
    end if;
    attempt := jsonb_build_array(p_project_id, p_kind, material, unit_name, p_quantity,
        p_zone_id, p_request_id, p_purchase_price, p_customer_price, p_destination_project, p_receipt_reference);

    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
        'sbuild:inventory-operation:' || actor::text || ':' || p_operation_id::text, 0));
    select * into existing from sbuild_private.inventory_operations
        where actor_id = actor and operation_id = p_operation_id;
    if found then
        if existing.payload <> attempt then
            raise exception using errcode = '22023', message = 'Operation ID reused with different inventory data';
        end if;
        return existing.movement_id;
    end if;

    if p_request_id is not null and not exists (
        select 1 from public.sbuild_material_requests r
        where r.id = p_request_id and r.project_id = p_project_id
            and r.zone_id is not distinct from p_zone_id and r.status in ('approved', 'ordered', 'delivered')
    ) then
        raise exception using errcode = '22023', message = 'Inventory request must be approved and match project and zone';
    end if;

    -- Both directions use the same lock order for concurrent movements.
    first_lock := pg_catalog.hashtextextended(p_project_id::text || lower(material) || '|' || unit_name, 0);
    if p_kind = 'transfer' then
        second_lock := pg_catalog.hashtextextended(p_destination_project::text || lower(material) || '|' || unit_name, 0);
        perform pg_catalog.pg_advisory_xact_lock(least(first_lock, second_lock));
        perform pg_catalog.pg_advisory_xact_lock(greatest(first_lock, second_lock));
    else
        perform pg_catalog.pg_advisory_xact_lock(first_lock);
    end if;

    -- Only a new receipt is a purchase posting. Never block issues, returns or
    -- consumption; do not impose an artificial cap on unlinked actuals.
    if p_kind = 'receipt' and p_request_id is not null then
        -- Links are created under FOR UPDATE on the request, so attaching a
        -- budget row can't race an unlinked receipt on the same request.
        perform 1 from public.sbuild_material_requests r where r.id=p_request_id for share;
        select * into linked from public.sbuild_material_request_estimate_links where request_id=p_request_id;
        if found then
            if (linked.project_id,linked.zone_id,linked.unit) is distinct from (p_project_id,p_zone_id,unit_name) then
                raise check_violation using message='Закупівля має відповідати об’єкту, зоні й одиниці кошторису';
            end if;
            -- Shared by every request linked to this row, even if material labels differ.
            select item.quantity into planned from public.sbuild_estimate_items item
              where item.id=linked.estimate_item_id and item.project_id=p_project_id
                and item.zone_id=p_zone_id and btrim(item.unit)=unit_name and item.status::text='approved'
              for no key update;
            if not found or planned is null or planned < 0 or not (planned < 'Infinity'::numeric) then
                raise check_violation using message='Не знайдено чинний погоджений рядок кошторису';
            end if;
            select coalesce(sum(m.quantity),0), coalesce(sum(round(m.quantity*m.purchase_price*100)),0),
              coalesce(bool_or(m.purchase_price is null or m.purchase_price<=0 or not (m.purchase_price<'Infinity'::numeric)),false)
              into purchased,spent_cents,missing_cost
              from public.sbuild_material_request_estimate_links l
              join public.sbuild_inventory_movements m on m.request_id=l.request_id
                and m.project_id=l.project_id and m.zone_id=l.zone_id and btrim(m.unit)=l.unit
                and m.kind='receipt' and m.quantity>0
              where l.estimate_item_id=linked.estimate_item_id
                and l.project_id=linked.project_id and l.zone_id=linked.zone_id and l.unit=linked.unit;
            extra_quantity := greatest(purchased+p_quantity-planned,0)-greatest(purchased-planned,0);
            required_cents := case when extra_quantity>0 then greatest(1,ceil(extra_quantity*p_purchase_price*100)) else 0 end;
            select b.ceiling_cents into purchase_budget from sbuild_private.material_estimate_purchase_budgets b
             where b.estimate_item_id=linked.estimate_item_id and b.project_id=p_project_id;
            if purchase_budget is not null then
                if missing_cost or p_purchase_price<=0 then raise check_violation using message='Потрібно звірити невідомі закупівельні ціни за цим кошторисним рядком'; end if;
                fresh_cents := round(p_quantity*p_purchase_price*100);
                -- Ask for the larger uncovered amount; quantity and monetary excess overlap.
                required_cents := greatest(required_cents,
                   greatest(spent_cents+fresh_cents-purchase_budget,0)-greatest(spent_cents-purchase_budget,0));
            end if;
            if required_cents>0 then
                select proposal.id into approval from public.sbuild_material_overrun_proposals proposal
                  join public.sbuild_material_overrun_decisions decision
                    on decision.proposal_id=proposal.id and decision.outcome='accepted'
                  where proposal.request_id=p_request_id and proposal.project_id=p_project_id
                    and proposal.zone_id=p_zone_id and proposal.extra_cents>=required_cents
                    and not exists (select 1 from sbuild_private.material_purchase_approval_uses u where u.proposal_id=proposal.id)
                  order by proposal.extra_cents,decision.reviewed_at,proposal.id limit 1;
                if not found then
                    raise check_violation using message='Перед закупівлею понад кошторис потрібне погодження власника';
                end if;
            end if;
        end if;
    end if;

    movement := public.sbuild_record_inventory(p_project_id, p_kind, material, unit_name,
        p_quantity, p_zone_id, p_request_id, p_purchase_price, p_customer_price,
        '', p_destination_project, p_receipt_reference);
    insert into sbuild_private.inventory_operations(actor_id, operation_id, payload, movement_id)
        values (actor, p_operation_id, attempt, movement);
    if approval is not null then
        insert into sbuild_private.material_purchase_approval_uses(proposal_id,movement_id)
        values (approval,movement);
    end if;
    return movement;
end;
$$;

notify pgrst,'reload schema';
commit;
