-- Apply after the supported estimate-item and material-request schemas.
begin;
create table public.sbuild_material_request_estimate_links (
 request_id uuid primary key references public.sbuild_material_requests(id),
 estimate_item_id uuid not null references public.sbuild_estimate_items(id),
 project_id uuid not null references public.sbuild_projects(id),
 zone_id uuid not null references public.sbuild_zones(id),
 unit text not null,
 linked_by uuid not null references public.sbuild_profiles(user_id),
 linked_at timestamptz not null default clock_timestamp()
);
alter table public.sbuild_material_request_estimate_links enable row level security;
revoke all on public.sbuild_material_request_estimate_links from public,anon,authenticated,service_role;
grant select on public.sbuild_material_request_estimate_links to authenticated;
create policy material_estimate_link_owner_read on public.sbuild_material_request_estimate_links
 for select to authenticated using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));

create view public.sbuild_material_estimate_movement_history with(security_invoker=true) as
select link.request_id,link.estimate_item_id,link.project_id,link.zone_id, movement.id as movement_id,
 movement.kind,movement.quantity,movement.unit,movement.material_name,movement.created_at,link.linked_at
from public.sbuild_material_request_estimate_links link join public.sbuild_inventory_movements movement
 on movement.request_id=link.request_id and movement.project_id=link.project_id and movement.zone_id=link.zone_id
 and btrim(movement.unit)=link.unit and movement.created_at>link.linked_at
where movement.kind in ('receipt','issue');
revoke all on public.sbuild_material_estimate_movement_history from public,anon,authenticated,service_role;
grant select on public.sbuild_material_estimate_movement_history to authenticated;

create function public.sbuild_link_material_request_estimate_item(p_request_id uuid,p_estimate_item_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 request public.sbuild_material_requests%rowtype;
 saved uuid;
begin
 if actor is null or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
 select * into request from public.sbuild_material_requests r where r.id=p_request_id
   and sbuild_private.can_access_project(r.project_id) is true for update;
 if not found then raise insufficient_privilege; end if;
 select estimate_item_id into saved from public.sbuild_material_request_estimate_links where request_id=p_request_id;
 if found then
   if saved is distinct from p_estimate_item_id then
     raise unique_violation using message='This request already has a fixed estimate item';
   end if;
   return p_request_id;
 end if;
 if request.status is null or request.status not in ('approved','ordered','delivered')
   or request.zone_id is null or nullif(btrim(request.unit),'') is null then
   raise check_violation using message='An approved, zoned material request is required';
 end if;
 perform 1 from public.sbuild_estimate_items item where item.id=p_estimate_item_id
   and item.project_id=request.project_id and item.zone_id=request.zone_id
   and btrim(item.unit)=btrim(request.unit) and item.status::text='approved' for share;
 if not found then raise check_violation using message='Select the approved estimate item for this project, zone and unit'; end if;
 insert into public.sbuild_material_request_estimate_links(request_id,estimate_item_id,project_id,zone_id,unit,linked_by)
 values(p_request_id,p_estimate_item_id,request.project_id,request.zone_id,btrim(request.unit),actor);
 return p_request_id;
end;
$$;
revoke execute on function public.sbuild_link_material_request_estimate_item(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_link_material_request_estimate_item(uuid,uuid) to authenticated;
create function public.sbuild_material_estimate_candidates(p_request_id uuid)
returns table(estimate_item_id uuid,description text,unit text)
language sql stable security definer set search_path = '' as $$
 select item.id,item.description::text,item.unit::text
 from public.sbuild_material_requests request join public.sbuild_estimate_items item
   on item.project_id=request.project_id and item.zone_id=request.zone_id and btrim(item.unit)=btrim(request.unit)
 where request.id=p_request_id and request.status in ('approved','ordered','delivered')
   and item.status::text='approved' and (select auth.uid()) is not null
   and sbuild_private.is_owner() is true and sbuild_private.can_access_project(request.project_id) is true
 order by item.description,item.id
$$;
revoke execute on function public.sbuild_material_estimate_candidates(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_material_estimate_candidates(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
