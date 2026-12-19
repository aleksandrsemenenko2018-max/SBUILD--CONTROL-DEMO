-- Snapshot typed project dimensions at the same instant and on the same path as headings.
begin;

create table sbuild_private.client_operation_dimensions (
  operation_id uuid primary key references sbuild_private.client_operation_publications(operation_id),
  floor_id uuid,
  floor_label text,
  room_id uuid,
  room_label text,
  check ((floor_id is null) = (floor_label is null)),
  check ((room_id is null) = (room_label is null))
);
alter table sbuild_private.client_operation_dimensions enable row level security;
revoke all on sbuild_private.client_operation_dimensions from public,anon,authenticated,service_role;

create or replace function sbuild_private.capture_client_operation_headings()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_project uuid;
  target_zone uuid;
  current_project_name text;
  current_zone_label text;
  target_floor uuid;
  current_floor_label text;
  target_room uuid;
  current_room_label text;
begin
  select o.project_id, o.zone_id, p.name into strict target_project, target_zone, current_project_name
  from sbuild_private.client_operations o join public.sbuild_projects p on p.id = o.project_id
  where o.id = new.operation_id;

  if exists (
    select 1
    from sbuild_private.client_operation_publications pub
    join sbuild_private.client_operations o on o.id = pub.operation_id
    left join sbuild_private.client_operation_zone_headings h on h.operation_id = pub.operation_id
    where o.project_id = target_project and pub.period_start = new.period_start
      and pub.period_end = new.period_end and pub.operation_id <> new.operation_id and h.operation_id is null
  ) then
    raise check_violation using message = 'The selected period contains a publication without immutable headings';
  end if;

  with recursive zone_path as (
    select z.parent_id,array[z.id] as visited,array[z.name::text] as names,
      case when z.kind = 'floor' then z.id end as floor_id,
      case when z.kind = 'floor' then z.name::text end as floor_label,
      case when z.kind = 'room' then z.id end as room_id,
      case when z.kind = 'room' then z.name::text end as room_label
    from public.sbuild_zones z
    where z.id = target_zone and z.project_id = target_project and btrim(z.name) <> ''
    union all
    select z.parent_id,array_append(p.visited,z.id),array_prepend(z.name::text,p.names),
      coalesce(p.floor_id,case when z.kind = 'floor' then z.id end),
      coalesce(p.floor_label,case when z.kind = 'floor' then z.name::text end),
      coalesce(p.room_id,case when z.kind = 'room' then z.id end),
      coalesce(p.room_label,case when z.kind = 'room' then z.name::text end)
    from zone_path p
    join public.sbuild_zones z on z.id = p.parent_id and z.project_id = target_project
    where z.id <> all(p.visited) and btrim(z.name) <> ''
  )
  select array_to_string(path.names,' / '),path.floor_id,path.floor_label,path.room_id,path.room_label
    into current_zone_label,target_floor,current_floor_label,target_room,current_room_label
  from zone_path path where path.parent_id is null;

  if current_zone_label is null then
    raise check_violation using message = 'The published operation must have a complete project zone path';
  end if;

  insert into sbuild_private.client_operation_period_headings (project_id, period_start, period_end, project_name)
  values (target_project, new.period_start, new.period_end, current_project_name)
  on conflict (project_id, period_start, period_end) do nothing;
  insert into sbuild_private.client_operation_zone_headings (operation_id, zone_label)
  values (new.operation_id, current_zone_label);
  insert into sbuild_private.client_operation_dimensions(operation_id,floor_id,floor_label,room_id,room_label)
  values (new.operation_id,target_floor,current_floor_label,target_room,current_room_label);
  return null;
end;
$$;

create function public.sbuild_client_operation_dimensions(project uuid,start_day date,end_day date)
returns table(operation_id uuid,floor_id uuid,floor_label text,room_id uuid,room_label text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read publication dimensions';
  end if;
  return query
    select pub.operation_id,d.floor_id,d.floor_label,d.room_id,d.room_label
    from sbuild_private.client_operation_publications pub
    join sbuild_private.client_operations operation on operation.id = pub.operation_id
    left join sbuild_private.client_operation_dimensions d on d.operation_id = pub.operation_id
    where operation.project_id = project and pub.period_start = start_day and pub.period_end = end_day
    order by pub.operation_id;
end;
$$;
revoke execute on function public.sbuild_client_operation_dimensions(uuid,date,date) from public,anon,service_role;
grant execute on function public.sbuild_client_operation_dimensions(uuid,date,date) to authenticated;

notify pgrst, 'reload schema';
commit;
