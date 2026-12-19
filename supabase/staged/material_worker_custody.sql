-- Worker custody extends canonical stock movements without deducting consumed stock twice.
begin;

create table public.sbuild_material_worker_issues (
  movement_id uuid primary key references public.sbuild_inventory_movements(id),
  project_id uuid not null references public.sbuild_projects(id),
  zone_id uuid not null references public.sbuild_zones(id),
  worker_id uuid not null,
  issued_by uuid not null,
  material_name text not null,
  unit text not null,
  quantity numeric not null check (quantity > 0 and quantity <= 1000000000),
  settled_quantity numeric not null default 0 check (settled_quantity >= 0 and settled_quantity <= quantity),
  issued_at timestamptz not null default clock_timestamp()
);
create index sbuild_material_worker_issues_project_idx
  on public.sbuild_material_worker_issues(project_id,worker_id,movement_id);

create table public.sbuild_material_worker_settlements (
  actor_id uuid not null,
  operation_id uuid not null,
  issue_id uuid not null references public.sbuild_material_worker_issues(movement_id),
  kind text not null check (kind in ('consume','return')),
  quantity numeric not null check (quantity > 0 and quantity <= 1000000000),
  stock_movement_id uuid unique references public.sbuild_inventory_movements(id),
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(actor_id,operation_id),
  check ((kind = 'return') = (stock_movement_id is not null))
);
create index sbuild_material_worker_settlements_issue_idx
  on public.sbuild_material_worker_settlements(issue_id);

alter table public.sbuild_material_worker_issues enable row level security;
alter table public.sbuild_material_worker_settlements enable row level security;
revoke all on public.sbuild_material_worker_issues,public.sbuild_material_worker_settlements from public,anon,authenticated;
grant select on public.sbuild_material_worker_issues,public.sbuild_material_worker_settlements to authenticated;

create policy worker_issue_read on public.sbuild_material_worker_issues for select to authenticated using (
  sbuild_private.can_manage_project(project_id)
  or (worker_id = (select auth.uid()) and sbuild_private.can_access_project(project_id))
);
create policy worker_settlement_read on public.sbuild_material_worker_settlements for select to authenticated using (
  exists (select 1 from public.sbuild_material_worker_issues issue where issue.movement_id = sbuild_material_worker_settlements.issue_id)
);

create function public.sbuild_issue_material_to_worker(
  p_operation_id uuid,p_project_id uuid,p_zone_id uuid,p_worker_id uuid,p_material_name text,p_unit text,
  p_quantity numeric,p_request_id uuid default null,p_purchase_price numeric default 0,p_customer_price numeric default 0
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  issued_id uuid;
begin
  if actor is null or sbuild_private.can_manage_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project manager can issue materials to a worker';
  end if;
  if p_operation_id is null or p_quantity is null or p_quantity <= 0 or p_quantity > 1000000000
    or p_quantity <> round(p_quantity,3)
    or not exists (select 1 from public.sbuild_zones z where z.id = p_zone_id and z.project_id = p_project_id) then
    raise invalid_parameter_value using message = 'Provide a valid project zone, quantity and operation ID';
  end if;
  if not exists (select 1 from sbuild_private.work_assignment_roster(p_project_id) member where member.user_id = p_worker_id) then
    raise insufficient_privilege using message = 'The recipient must be an active member of this project';
  end if;

  issued_id := public.sbuild_record_inventory_once(md5('sbuild:custody:issue:' || p_operation_id)::uuid,
    p_project_id,'issue',p_material_name,p_unit,p_quantity,p_zone_id,p_request_id,p_purchase_price,p_customer_price);
  insert into public.sbuild_material_worker_issues
    (movement_id,project_id,zone_id,worker_id,issued_by,material_name,unit,quantity)
  select movement.id,p_project_id,p_zone_id,p_worker_id,actor,movement.material_name,movement.unit,-movement.quantity
  from public.sbuild_inventory_movements movement
  where movement.id = issued_id and movement.kind = 'issue'
  on conflict (movement_id) do nothing;

  if not exists (select 1 from public.sbuild_material_worker_issues issue
    where issue.movement_id = issued_id and issue.worker_id = p_worker_id and issue.issued_by = actor
      and issue.quantity = p_quantity and issue.project_id = p_project_id and issue.zone_id = p_zone_id) then
    raise invalid_parameter_value using message = 'Issue operation ID reused with different custody data';
  end if;
  return issued_id;
end;
$$;

create function public.sbuild_settle_worker_material(
  p_operation_id uuid,p_issue_id uuid,p_kind text,p_quantity numeric
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  issue public.sbuild_material_worker_issues%rowtype;
  previous public.sbuild_material_worker_settlements%rowtype;
  stock_id uuid;
  purchase numeric;
  customer numeric;
begin
  if actor is null then
    raise insufficient_privilege using message = 'Sign in to settle worker materials';
  end if;
  if p_operation_id is null or p_kind is null or p_kind not in ('consume','return')
    or p_quantity is null or p_quantity <= 0 or p_quantity > 1000000000 or p_quantity <> round(p_quantity,3) then
    raise invalid_parameter_value using message = 'Provide a valid material settlement and quantity';
  end if;

  -- Different operations can settle the same issue concurrently. Serialize the balance updates.
  select * into issue from public.sbuild_material_worker_issues i where i.movement_id = p_issue_id for update;
  if not found or (sbuild_private.can_manage_project(issue.project_id) is distinct from true
    and (p_kind = 'return' or issue.worker_id is distinct from actor
      or sbuild_private.can_access_project(issue.project_id) is distinct from true)) then
    raise insufficient_privilege using message = 'This material issue is unavailable to you';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild:custody:settle:' || actor || ':' || p_operation_id,0));
  select * into previous from public.sbuild_material_worker_settlements s
    where s.actor_id = actor and s.operation_id = p_operation_id;
  if found then
    if row(previous.issue_id,previous.kind,previous.quantity) is distinct from row(p_issue_id,p_kind,p_quantity) then
      raise invalid_parameter_value using message = 'Settlement operation ID reused with different custody data';
    end if;
    return true;
  end if;

  -- Updating the locked balance also makes stale repeatable-read transactions retry.
  update public.sbuild_material_worker_issues i set settled_quantity = i.settled_quantity + p_quantity
  where i.movement_id = issue.movement_id and i.settled_quantity + p_quantity <= i.quantity;
  if not found then
    raise check_violation using message = 'Material settlement exceeds the quantity still held by the worker';
  end if;
  if p_kind = 'return' then
    select movement.purchase_price,movement.customer_price into purchase,customer
      from public.sbuild_inventory_movements movement where movement.id = p_issue_id;
    -- Credit stock without replaying procurement receipt progress. The settlement retains the issue link.
    stock_id := public.sbuild_record_inventory_once(md5('sbuild:custody:return:' || p_operation_id)::uuid,
      issue.project_id,'receipt',issue.material_name,issue.unit,p_quantity,issue.zone_id,null,
      coalesce(purchase,0),coalesce(customer,0));
    if not exists (select 1 from public.sbuild_inventory_movements m
      where m.id = stock_id and m.kind = 'receipt' and m.quantity = p_quantity) then
      raise check_violation using message = 'The warehouse return did not preserve the settled quantity';
    end if;
  end if;
  insert into public.sbuild_material_worker_settlements(actor_id,operation_id,issue_id,kind,quantity,stock_movement_id)
    values (actor,p_operation_id,p_issue_id,p_kind,p_quantity,stock_id);
  return true;
end;
$$;

revoke execute on function public.sbuild_issue_material_to_worker(uuid,uuid,uuid,uuid,text,text,numeric,uuid,numeric,numeric),
  public.sbuild_settle_worker_material(uuid,uuid,text,numeric) from public,anon;
grant execute on function public.sbuild_issue_material_to_worker(uuid,uuid,uuid,uuid,text,text,numeric,uuid,numeric,numeric),
  public.sbuild_settle_worker_material(uuid,uuid,text,numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
