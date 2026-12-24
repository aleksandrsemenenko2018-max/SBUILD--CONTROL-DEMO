-- An additive snapshot for operation publications. Historical headings are never backfilled.
begin;

create table sbuild_private.client_operation_period_headings (
  project_id uuid not null references public.sbuild_projects(id),
  period_start date not null,
  period_end date not null,
  project_name text not null check (btrim(project_name) <> ''),
  primary key (project_id, period_start, period_end)
);
create table sbuild_private.client_operation_zone_headings (
  operation_id uuid primary key references sbuild_private.client_operation_publications(operation_id),
  zone_label text not null check (btrim(zone_label) <> '')
);

alter table sbuild_private.client_operation_period_headings enable row level security;
alter table sbuild_private.client_operation_zone_headings enable row level security;
revoke all on sbuild_private.client_operation_period_headings, sbuild_private.client_operation_zone_headings
from public, anon, authenticated, service_role;

create function sbuild_private.capture_client_operation_headings()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_project uuid;
  target_zone uuid;
  current_project_name text;
  current_zone_label text;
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
    select z.parent_id, array[z.id] as visited, array[z.name::text] as names
    from public.sbuild_zones z
    where z.id = target_zone and z.project_id = target_project and btrim(z.name) <> ''
    union all
    select z.parent_id, array_append(p.visited, z.id), array_prepend(z.name::text, p.names)
    from zone_path p
    join public.sbuild_zones z on z.id = p.parent_id and z.project_id = target_project
    where z.id <> all(p.visited) and btrim(z.name) <> ''
  )
  select array_to_string(names, ' / ') into current_zone_label
  from zone_path where parent_id is null;

  if current_zone_label is null then
    raise check_violation using message = 'The published operation must have a complete project zone path';
  end if;

  insert into sbuild_private.client_operation_period_headings (project_id, period_start, period_end, project_name)
  values (target_project, new.period_start, new.period_end, current_project_name)
  on conflict (project_id, period_start, period_end) do nothing;
  insert into sbuild_private.client_operation_zone_headings (operation_id, zone_label)
  values (new.operation_id, current_zone_label);
  return null;
end;
$$;
revoke execute on function sbuild_private.capture_client_operation_headings()
from public, anon, authenticated, service_role;

-- Replays use ON CONFLICT DO NOTHING and never run this trigger.
create trigger capture_client_operation_headings after insert on sbuild_private.client_operation_publications
for each row execute function sbuild_private.capture_client_operation_headings();

create function public.sbuild_client_operation_headings(project uuid, start_day date, end_day date)
returns table(operation_id uuid, project_name text, zone_label text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not sbuild_private.is_owner() then
    raise insufficient_privilege using message = 'An owner must read publication headings';
  end if;

  if exists (
    select 1
    from sbuild_private.client_operation_publications pub
    join sbuild_private.client_operations o on o.id = pub.operation_id
    left join sbuild_private.client_operation_period_headings p on p.project_id = o.project_id
      and p.period_start = pub.period_start and p.period_end = pub.period_end
    left join sbuild_private.client_operation_zone_headings z on z.operation_id = pub.operation_id
    where o.project_id = project and pub.period_start = start_day and pub.period_end = end_day
      and (p.project_id is null or z.operation_id is null)
  ) then
    raise check_violation using message = 'The selected period contains a publication without immutable headings';
  end if;

  return query
    select o.id, p.project_name, z.zone_label
    from sbuild_private.client_operation_publications pub
    join sbuild_private.client_operations o on o.id = pub.operation_id
    join sbuild_private.client_operation_period_headings p on p.project_id = o.project_id
      and p.period_start = pub.period_start and p.period_end = pub.period_end
    join sbuild_private.client_operation_zone_headings z on z.operation_id = pub.operation_id
    where o.project_id = project and pub.period_start = start_day and pub.period_end = end_day
    order by o.id;
end;
$$;

revoke execute on function public.sbuild_client_operation_headings(uuid,date,date) from public, anon, service_role;
grant execute on function public.sbuild_client_operation_headings(uuid,date,date) to authenticated;
commit;
