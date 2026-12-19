-- Apply after work-assignments-fixture.sql in the dedicated disposable database.
begin;
do $$
begin
  if current_database() <> 'sbuild_worker_production_finance_test' then
    raise exception 'Use the disposable worker production finance test database';
  end if;
end
$$;
alter table public.sbuild_work_reports
  add column work_date date not null,
  add column quantity numeric not null,
  add column unit text,
  add column worker_rate numeric,
  add column client_rate numeric;
create table public.sbuild_weekly_payouts (
  project_id uuid, worker_id uuid, week_start date, amount numeric, status text
);
create function sbuild_private.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sbuild_profiles
    where user_id = (select auth.uid()) and active and role = 'owner')
$$;
commit;
