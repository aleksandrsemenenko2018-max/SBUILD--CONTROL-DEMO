-- Apply after material_request_routing.sql. Shipment status does not post inventory.
begin;
create table public.sbuild_material_shipments (
 id uuid primary key, request_id uuid not null references public.sbuild_material_requests(id),
 project_id uuid not null references public.sbuild_projects(id),
 supplier_name text not null check(char_length(supplier_name) between 1 and 160),
 delivery_on date not null check(isfinite(delivery_on)),
 priority text not null check(priority in ('standard','urgent')),
 status text not null default 'planned' check(status in ('planned','in_transit','delivered')),
 revision integer not null default 0,
 created_by uuid not null references public.sbuild_profiles(user_id),
 created_at timestamptz not null default statement_timestamp()
);
create index material_shipments_request_idx on public.sbuild_material_shipments(request_id);
create index material_shipments_project_idx on public.sbuild_material_shipments(project_id,delivery_on,id);
create table public.sbuild_material_shipment_events (
 shipment_id uuid not null references public.sbuild_material_shipments(id),
 revision integer not null, status text not null,
 actor_id uuid not null references public.sbuild_profiles(user_id),
 recorded_at timestamptz not null default statement_timestamp(),
 primary key(shipment_id,revision)
);
alter table public.sbuild_material_shipments enable row level security;
alter table public.sbuild_material_shipment_events enable row level security;
revoke all on public.sbuild_material_shipments,public.sbuild_material_shipment_events from public,anon,authenticated,service_role;
grant select on public.sbuild_material_shipments,public.sbuild_material_shipment_events to authenticated;

create function sbuild_private.can_read_material_shipment(pid uuid,rid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select sbuild_private.can_access_project(pid) is true and (
   sbuild_private.is_owner() is true
   or exists(select 1 from public.sbuild_material_requests r where r.id=rid and r.project_id=pid and r.requested_by=(select auth.uid()))
   or (sbuild_private.can_manage_project(pid) is true and exists(
     select 1 from public.sbuild_material_request_assignments a where a.project_id=pid and a.request_id=rid
      and a.manager_id=(select auth.uid())))
 )
$$;
revoke execute on function sbuild_private.can_read_material_shipment(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function sbuild_private.can_read_material_shipment(uuid,uuid) to authenticated;
create policy material_shipment_read on public.sbuild_material_shipments for select to authenticated
 using (sbuild_private.can_read_material_shipment(project_id,request_id));
create policy material_shipment_event_read on public.sbuild_material_shipment_events for select to authenticated
 using (exists(select 1 from public.sbuild_material_shipments shipment where shipment.id=shipment_id));

create function sbuild_private.can_manage_material_shipment(pid uuid,rid uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
 return actor is not null and sbuild_private.can_manage_project(pid) is true
   and (sbuild_private.is_owner() is true or (
     exists(select 1 from public.sbuild_material_request_assignments a
       where a.project_id=pid and a.request_id=rid and a.manager_id=actor)
     and sbuild_private.material_route_manager_eligible(pid,actor)));
end;
$$;
revoke execute on function sbuild_private.can_manage_material_shipment(uuid,uuid) from public,anon,authenticated,service_role;

create function public.sbuild_create_material_shipment(
 p_id uuid,p_request_id uuid,p_supplier_name text,p_delivery_on date,p_priority text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 request public.sbuild_material_requests%rowtype;
 saved public.sbuild_material_shipments%rowtype;
 supplier text := btrim(p_supplier_name,E' \r\n\t');
begin
 select * into request from public.sbuild_material_requests where id=p_request_id for share;
 if not found or sbuild_private.can_manage_material_shipment(request.project_id,p_request_id) is distinct from true then
   raise insufficient_privilege;
 end if;
 if request.status not in ('approved','ordered','delivered') then
   raise check_violation using message='The material request must be approved first';
 end if;
 insert into public.sbuild_material_shipments(id,request_id,project_id,supplier_name,delivery_on,priority,created_by)
 values(p_id,p_request_id,request.project_id,supplier,p_delivery_on,p_priority,actor) on conflict(id) do nothing;
 if found then
   insert into public.sbuild_material_shipment_events(shipment_id,revision,status,actor_id) values(p_id,0,'planned',actor);
 end if;
 select * into strict saved from public.sbuild_material_shipments where id=p_id;
 if (saved.request_id,saved.supplier_name,saved.delivery_on,saved.priority,saved.created_by)
   is distinct from (p_request_id,supplier,p_delivery_on,p_priority,actor) then raise unique_violation; end if;
 return p_id;
end;
$$;
create function public.sbuild_advance_material_shipment(p_id uuid,p_expected_revision integer,p_status text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 shipment public.sbuild_material_shipments%rowtype;
begin
 select * into shipment from public.sbuild_material_shipments where id=p_id for update;
 if not found or sbuild_private.can_manage_material_shipment(shipment.project_id,shipment.request_id) is distinct from true then
   raise insufficient_privilege;
 end if;
 perform 1 from public.sbuild_material_requests r where r.id=shipment.request_id
   and r.project_id=shipment.project_id and r.status in ('approved','ordered','delivered') for share;
 if not found then raise check_violation using message='The material request must remain authorized'; end if;
 if p_expected_revision is distinct from shipment.revision then raise serialization_failure; end if;
 if ((shipment.status='planned' and p_status='in_transit') or (shipment.status='in_transit' and p_status='delivered'))
    is distinct from true then raise check_violation using message='Advance shipment through its next status'; end if;
 update public.sbuild_material_shipments set status=p_status,revision=shipment.revision+1 where id=p_id;
 insert into public.sbuild_material_shipment_events(shipment_id,revision,status,actor_id)
 values(p_id,shipment.revision+1,p_status,actor);
 return shipment.revision+1;
end;
$$;
revoke execute on function public.sbuild_create_material_shipment(uuid,uuid,text,date,text),
 public.sbuild_advance_material_shipment(uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_create_material_shipment(uuid,uuid,text,date,text),
 public.sbuild_advance_material_shipment(uuid,integer,text) to authenticated;
notify pgrst, 'reload schema';
commit;
