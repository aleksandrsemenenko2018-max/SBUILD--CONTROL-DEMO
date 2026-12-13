-- Add baseline request and zone columns to the disposable warehouse fixture.
do $$ begin
  if current_database() <> 'sbuild_warehouse_test' then
    raise exception 'Use the disposable warehouse database';
  end if;
end $$;

create table public.sbuild_zones (id uuid primary key, project_id uuid not null);
insert into public.sbuild_zones values
 ('00000000-0000-4000-8000-000000000040','00000000-0000-4000-8000-000000000010'),
 ('00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000011');
alter table public.sbuild_material_requests
  add column requested_by uuid, add column work_type text, add column material_name text,
  add column unit text, add column quantity numeric;

create function sbuild_private.can_access_project(project uuid)
returns boolean language sql stable set search_path = '' as $$
  select sbuild_private.can_manage_project(project) or (
    project = '00000000-0000-4000-8000-000000000010'
    and (select auth.uid()) in (
      '00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004'
    )
  )
$$;

-- Test the added trigger independently of potentially stricter hosted RLS.
grant usage on schema auth to authenticated;
grant insert on public.sbuild_material_requests to authenticated;
