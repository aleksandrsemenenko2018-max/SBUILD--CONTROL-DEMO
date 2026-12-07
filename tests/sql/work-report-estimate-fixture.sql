-- Mirrors the read-only estimate catalog, only in the dedicated disposable database.
do $$
begin
  if current_database() <> 'sbuild_work_estimate_test' then
    raise exception 'Use the dedicated disposable estimate test database';
  end if;
end
$$;
create table public.sbuild_estimate_items (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  zone_id uuid references public.sbuild_zones(id),
  catalog_id uuid,
  description text not null,
  unit text not null,
  quantity numeric(14,3) not null,
  worker_rate numeric(14,2),
  client_rate numeric(14,2),
  status text not null,
  created_at timestamptz not null default now()
);
alter table public.sbuild_work_reports
  add column catalog_id uuid, add column unit text;
create table public.sbuild_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  entity_table text not null,
  entity_id uuid not null,
  action text not null,
  details jsonb not null
);
