-- Validate on isolated PostgreSQL before deploying.
begin;

create table public.sbuild_project_cost_plans (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.sbuild_projects(id),
  planned_cents bigint not null check (planned_cents between 0 and 100000000000000),
  recorded_by uuid not null default auth.uid() references public.sbuild_profiles(user_id),
  recorded_at timestamptz not null default statement_timestamp()
);
create index sbuild_project_cost_plans_latest
  on public.sbuild_project_cost_plans(project_id, recorded_at desc, id desc);

alter table public.sbuild_project_cost_plans enable row level security;
revoke all on public.sbuild_project_cost_plans from public, anon, authenticated;
grant select on public.sbuild_project_cost_plans to authenticated;
grant insert (project_id, planned_cents) on public.sbuild_project_cost_plans to authenticated;

create policy project_cost_plan_read on public.sbuild_project_cost_plans
  for select to authenticated using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));
create policy project_cost_plan_record on public.sbuild_project_cost_plans
  for insert to authenticated with check (
    (select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id) and recorded_by = (select auth.uid())
  );

commit;
