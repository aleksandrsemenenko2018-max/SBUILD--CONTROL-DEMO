-- Extend the disposable work-estimate suite after work_report_estimate_limits.sql.
do $$
begin
  if current_database() <> 'sbuild_work_estimate_test' then
    raise exception 'Use the dedicated disposable estimate test database';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role;
  end if;
end;
$$;
alter table public.sbuild_work_reports add column description text, add column client_rate numeric,
  add column created_at timestamptz not null default statement_timestamp();
