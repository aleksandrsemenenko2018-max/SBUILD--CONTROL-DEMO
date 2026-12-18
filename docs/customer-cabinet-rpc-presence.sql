-- Optional client-cabinet route presence check (№368), on an approved isolated copy only.
-- This queries PostgreSQL catalog metadata, never invokes an application RPC,
-- and does not establish role access, correct behavior, or staging acceptance.
begin read only;
set local search_path = pg_catalog;
set local statement_timeout = '10s';

with required(signature, provided_by) as (
  values
    ('public.sbuild_customer_visible_projects()', 'customer_snapshot_access.sql'),
    ('public.sbuild_customer_report_snapshots(uuid)', 'customer_snapshot_access.sql'),
    ('public.sbuild_customer_request_projects()', 'customer_project_requests.sql'),
    ('public.sbuild_customer_hidden_work_projects()', 'customer_hidden_work_archive.sql'),
    ('public.sbuild_customer_hidden_work_archive(uuid)', 'customer_hidden_work_archive.sql')
)
select signature, provided_by,
  case when pg_catalog.to_regprocedure(signature) is null
    then 'not present' else 'present; verify fingerprint and client role' end as stage_presence
from required
order by signature;
rollback;
