-- Stage after the estimate catalog and work report approval guards.
-- Old records remain unlinked. Never infer a line from description/unit.
begin;
alter table public.sbuild_work_reports
  add column estimate_item_id uuid references public.sbuild_estimate_items(id);

create index sbuild_work_reports_estimate_item_idx on public.sbuild_work_reports(estimate_item_id)
  where estimate_item_id is not null;

-- A real row update creates a conflicting version under repeatable read as well
-- as serializing concurrent approvals under read committed.
create table sbuild_private.work_estimate_guards (
  estimate_item_id uuid primary key references public.sbuild_estimate_items(id) on delete cascade,
  revision bigint not null
);
alter table sbuild_private.work_estimate_guards enable row level security;
revoke all on sbuild_private.work_estimate_guards from public, anon, authenticated;

create function sbuild_private.lock_work_estimate_item(item_id uuid)
returns void language sql volatile security invoker set search_path = '' as $$
  insert into sbuild_private.work_estimate_guards as guard(estimate_item_id,revision)
  values (item_id,1)
  on conflict (estimate_item_id) do update set revision = guard.revision + 1
$$;
revoke execute on function sbuild_private.lock_work_estimate_item(uuid) from public, anon, authenticated;

create function sbuild_private.enforce_work_report_estimate_item()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  item public.sbuild_estimate_items%rowtype;
  approved_quantity numeric;
begin
  if tg_op = 'DELETE' then
    if old.estimate_item_id is not null and old.status = 'owner_approved' then
      raise check_violation using message = 'An approved linked report cannot be deleted';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.estimate_item_id is distinct from new.estimate_item_id then
      raise check_violation using message = 'The estimate link is immutable';
    end if;
    if new.estimate_item_id is null then return new; end if;
    if old.status = 'owner_approved' and row(new.status,new.quantity,new.project_id,new.zone_id,new.catalog_id,new.unit)
      is distinct from row(old.status,old.quantity,old.project_id,old.zone_id,old.catalog_id,old.unit) then
      raise check_violation using message = 'An approved linked quantity is immutable';
    end if;
  end if;
  if new.estimate_item_id is null then return new; end if;

  select * into item from public.sbuild_estimate_items line
  where line.id = new.estimate_item_id and line.project_id = new.project_id for share;
  if not found or row(item.zone_id,item.catalog_id,item.unit)
    is distinct from row(new.zone_id,new.catalog_id,new.unit) then
    raise check_violation using message = 'The estimate line does not match the report scope and unit';
  end if;
  if (new.quantity > 0 and new.quantity < 'Infinity'::numeric
    and item.quantity > 0 and item.quantity < 'Infinity'::numeric) is not true then
    raise check_violation using message = 'The linked estimate and report must have positive finite quantities';
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'owner_approved' then
      raise check_violation using message = 'Submit a linked report before approving it';
    end if;
  elsif new.status = 'owner_approved' and old.status is distinct from new.status then
    perform sbuild_private.lock_work_estimate_item(item.id);
    select coalesce(sum(report.quantity),0) into approved_quantity
    from public.sbuild_work_reports report
    where report.estimate_item_id = item.id and report.status = 'owner_approved';
    if approved_quantity + new.quantity > item.quantity then
      raise check_violation using message = 'The report would exceed the estimate line quantity';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_work_report_estimate_item() from public, anon, authenticated;
create trigger zz_enforce_work_report_estimate_item before insert or update or delete on public.sbuild_work_reports
for each row execute function sbuild_private.enforce_work_report_estimate_item();

create function sbuild_private.enforce_linked_estimate_item_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  approved_quantity numeric;
begin
  if not exists (select 1 from public.sbuild_work_reports report where report.estimate_item_id = old.id) then
    return new;
  end if;
  if row(new.project_id,new.zone_id,new.catalog_id,new.unit)
    is distinct from row(old.project_id,old.zone_id,old.catalog_id,old.unit) then
    raise check_violation using message = 'A linked estimate line cannot change project, zone, catalog item or unit';
  end if;
  if new.quantity is distinct from old.quantity then
    perform sbuild_private.lock_work_estimate_item(old.id);
    select coalesce(sum(report.quantity),0) into approved_quantity
    from public.sbuild_work_reports report
    where report.estimate_item_id = old.id and report.status = 'owner_approved';
    if new.quantity is null or new.quantity <= 0 or new.quantity >= 'Infinity'::numeric
      or new.quantity < approved_quantity then
      raise check_violation using message = 'The estimate quantity cannot be reduced below approved work';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_linked_estimate_item_update() from public, anon, authenticated;
create trigger enforce_linked_estimate_item_update before update of project_id,zone_id,catalog_id,unit,quantity
on public.sbuild_estimate_items for each row execute function sbuild_private.enforce_linked_estimate_item_update();

create function sbuild_private.list_report_estimate_items(pid uuid,zid uuid)
returns table (id uuid, description text, unit text, catalog_id uuid)
language sql stable security definer set search_path = '' as $$
  select item.id,item.description,item.unit,item.catalog_id
  from public.sbuild_estimate_items item
  where (select auth.uid()) is not null and sbuild_private.can_access_project(pid) is true
    and item.project_id = pid and item.zone_id is not distinct from zid
    and item.quantity > 0 and item.quantity < 'Infinity'::numeric
  order by item.description,item.id limit 100
$$;
create function public.sbuild_list_report_estimate_items(p_project_id uuid,p_zone_id uuid)
returns table (id uuid, description text, unit text, catalog_id uuid)
language sql stable security invoker set search_path = ''
as $$ select * from sbuild_private.list_report_estimate_items(p_project_id,p_zone_id) $$;

revoke execute on function sbuild_private.list_report_estimate_items(uuid,uuid),
  public.sbuild_list_report_estimate_items(uuid,uuid) from public,anon;
grant execute on function sbuild_private.list_report_estimate_items(uuid,uuid),
  public.sbuild_list_report_estimate_items(uuid,uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    revoke all on sbuild_private.work_estimate_guards from service_role;
    revoke execute on function sbuild_private.lock_work_estimate_item(uuid),
      sbuild_private.enforce_work_report_estimate_item(),sbuild_private.enforce_linked_estimate_item_update(),
      sbuild_private.list_report_estimate_items(uuid,uuid),
      public.sbuild_list_report_estimate_items(uuid,uuid) from service_role;
  end if;
end
$$;
notify pgrst, 'reload schema';
commit;
