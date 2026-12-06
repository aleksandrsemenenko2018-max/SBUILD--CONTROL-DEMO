-- Fill optional receipt catalog metadata in the disposable workflow clone only.
begin;
do $$ begin
  if current_database() <> 'sbuild_staging_catalog_test'
    or to_regprocedure('public.sbuild_finalize_work_report(uuid)') is null
    or to_regclass('public.sbuild_expenses') is not null then
    raise exception 'Use the disposable staged-workflow clone';
  end if;
end $$;
alter table public.sbuild_work_reports add column catalog_id uuid;
create table public.sbuild_estimate_items (
  id uuid primary key, project_id uuid, zone_id uuid, catalog_id uuid,
  description text, unit text, quantity numeric(14,3)
);
create table public.sbuild_expenses (
  id uuid primary key,
  project_id uuid,
  description text,
  amount numeric,
  incurred_on date,
  receipt_path text
);
create function storage.foldername(object_name text)
returns text[] language sql immutable as $$
  select string_to_array(object_name,'/')
$$;
commit;
