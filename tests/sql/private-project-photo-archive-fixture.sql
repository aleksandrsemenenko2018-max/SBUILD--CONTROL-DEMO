-- The disposable work-photo evidence fixture does not model the existing archive timestamp.
alter table public.sbuild_work_photos add column created_at timestamptz not null default statement_timestamp();
