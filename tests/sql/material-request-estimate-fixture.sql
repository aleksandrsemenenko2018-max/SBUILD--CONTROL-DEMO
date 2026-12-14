-- Disposable integrated procurement database: minimal estimate identity shape.
create table public.sbuild_estimate_items (
 id uuid primary key,project_id uuid not null references public.sbuild_projects(id),
 zone_id uuid references public.sbuild_zones(id),description text not null,unit text not null,status text not null,quantity numeric not null default 10
);
