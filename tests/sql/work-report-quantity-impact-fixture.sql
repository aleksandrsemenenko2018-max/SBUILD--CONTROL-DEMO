-- If the operations suite has no payroll tables, shape just the read-only test contract.
create table if not exists public.sbuild_weekly_payouts(
 project_id uuid not null,worker_id uuid not null,week_start date not null,status text not null,
 amount numeric not null,paid_on date,recorded_by uuid
);