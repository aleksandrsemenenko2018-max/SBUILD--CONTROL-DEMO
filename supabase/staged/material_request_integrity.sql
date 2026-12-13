-- Apply with the matched warehouse app after the baseline warehouse RPC migration.
begin;

create function sbuild_private.enforce_material_request_integrity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if actor is null or new.requested_by is distinct from actor
      or sbuild_private.can_access_project(new.project_id) is distinct from true
      or new.status is distinct from 'requested' then
      raise insufficient_privilege using message = 'A project member must submit their own pending request';
    end if;
  else
    if (new.id, new.project_id, new.requested_by) is distinct from (old.id, old.project_id, old.requested_by)
      or (old.status is distinct from 'requested' and
        (new.project_id, new.zone_id, new.work_type, new.material_name, new.unit, new.quantity)
          is distinct from (old.project_id, old.zone_id, old.work_type, old.material_name, old.unit, old.quantity)) then
      raise check_violation using message = 'Do not replace the request project, requester or approved details';
    end if;
    if actor is null or sbuild_private.can_access_project(new.project_id) is distinct from true
      or sbuild_private.can_access_project(old.project_id) is distinct from true then
      raise insufficient_privilege using message = 'The request project is unavailable';
    end if;
    if actor is distinct from old.requested_by
      and sbuild_private.can_manage_project(old.project_id) is distinct from true then
      raise insufficient_privilege using message = 'Only the requester or a project manager may edit a request';
    end if;
    if new.status is distinct from old.status then
      if (old.status = 'requested' and new.status in ('approved', 'rejected'))
        or new.status = 'rejected' and old.status in ('approved', 'ordered') then
        if sbuild_private.is_owner() is distinct from true then
          raise insufficient_privilege using message = 'An owner must approve or reject a material request';
        end if;
      elsif (old.status = 'approved' and new.status = 'ordered')
        or (old.status = 'ordered' and new.status = 'delivered') then
        if sbuild_private.can_manage_project(new.project_id) is distinct from true then
          raise insufficient_privilege using message = 'A project manager must advance approved procurement';
        end if;
      else
        raise check_violation using message = 'Advance procurement through the approved order';
      end if;
    end if;
  end if;

  -- A rejected legacy request may be closed without silently supplying unknown details.
  if new.status = 'rejected' then return new; end if;
  if new.project_id is null or new.zone_id is null or
    coalesce(char_length(btrim(new.work_type)), 0) not between 1 and 200 or
    coalesce(char_length(btrim(new.material_name)), 0) not between 1 and 200 or
    coalesce(char_length(btrim(new.unit)), 0) not between 1 and 30 or
    new.quantity is null or new.quantity <= 0 or new.quantity > 1000000000 then
    raise check_violation using message = 'Specify project, zone, work type, material, unit and positive quantity';
  end if;
  perform 1 from public.sbuild_zones z where z.id = new.zone_id and z.project_id = new.project_id for share;
  if not found then
    raise check_violation using message = 'The request zone must belong to the selected project';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_material_request_integrity() from public, anon, authenticated;
create trigger enforce_material_request_integrity before insert or update
  on public.sbuild_material_requests for each row execute function sbuild_private.enforce_material_request_integrity();

create function sbuild_private.enforce_inventory_request_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  linked public.sbuild_material_requests%rowtype;
begin
  if new.kind in ('receipt', 'issue') and new.zone_id is not null and not exists (
    select 1 from public.sbuild_zones z where z.id = new.zone_id and z.project_id = new.project_id
  ) then
    raise check_violation using message = 'The movement zone must belong to the selected project';
  end if;
  if new.request_id is null then return new; end if;

  select * into linked from public.sbuild_material_requests r where r.id = new.request_id for share;
  if not found or (new.kind in ('receipt', 'issue')
    and linked.status in ('approved', 'ordered', 'delivered')
    and linked.project_id = new.project_id and linked.zone_id = new.zone_id
    and btrim(linked.material_name) = btrim(new.material_name)
    and btrim(linked.unit) = btrim(new.unit)
    and char_length(btrim(linked.work_type)) between 1 and 200) is not true then
    raise check_violation using message = 'A linked issue or receipt must match the approved request scope, material and unit';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_inventory_request_link() from public, anon, authenticated;
create trigger enforce_inventory_request_link before insert or update of project_id, zone_id,
  request_id, material_name, unit, kind on public.sbuild_inventory_movements
  for each row execute function sbuild_private.enforce_inventory_request_link();

commit;
