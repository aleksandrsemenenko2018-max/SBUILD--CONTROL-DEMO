-- Extend the disposable owner-summary fixture with notification source columns.
begin;
do $$
begin
  if to_regclass('sbuild_private.project_notification_events') is not null
    or to_regprocedure('public.sbuild_owner_daily_summary(date,uuid)') is null then
    raise exception 'Use the disposable owner-summary fixture';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end;
$$;
alter table public.sbuild_work_assignments
  add column id uuid primary key default gen_random_uuid(),
  add column assigned_to uuid;
alter table public.sbuild_work_reports
  add column id uuid primary key default gen_random_uuid(),
  add column worker_id uuid;
create table public.sbuild_profiles (user_id uuid primary key, role text not null, active boolean not null);
create table public.sbuild_project_members (
  project_id uuid not null, user_id uuid not null,
  primary key (project_id, user_id)
);
create table public.sbuild_issues (
  id uuid primary key, project_id uuid not null, status text not null, assigned_to uuid,
  description text
);
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000010','owner',true),
 ('00000000-0000-4000-8000-000000000011','worker',true),
 ('00000000-0000-4000-8000-000000000012','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011');
commit;
