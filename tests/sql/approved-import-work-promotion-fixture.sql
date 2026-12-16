-- Disposable catalogue schema behind the approved-import workflow fixture.
create table if not exists public.sbuild_work_catalog(
 id uuid primary key,title text not null,unit text not null,worker_rate numeric,client_rate numeric,
 approved_by uuid,approved_at timestamptz
);
