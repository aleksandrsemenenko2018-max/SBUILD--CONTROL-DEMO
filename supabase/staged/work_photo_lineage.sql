-- Additive, disabled until an approved producer integration exists. No public RPC.
begin;
create table sbuild_private.work_photo_lineage (
  transform_id uuid primary key,
  project_id uuid not null,
  report_id uuid not null,
  source_photo_id uuid not null references public.sbuild_work_photos(id),
  derivative_photo_id uuid not null unique references public.sbuild_work_photos(id),
  source_object_id uuid not null,
  derivative_object_id uuid not null,
  source_version text not null check(length(btrim(source_version)) > 0),
  derivative_version text not null check(length(btrim(derivative_version)) > 0),
  source_sha256 text not null check(source_sha256 ~ '^[a-f0-9]{64}$'),
  derivative_sha256 text not null check(derivative_sha256 ~ '^[a-f0-9]{64}$'),
  verifier_profile text not null check(length(btrim(verifier_profile)) > 0),
  verified_at timestamptz not null default clock_timestamp(),
  check(source_photo_id <> derivative_photo_id),
  check(source_object_id <> derivative_object_id)
);
alter table sbuild_private.work_photo_lineage enable row level security;
revoke all on sbuild_private.work_photo_lineage from public, anon, authenticated, service_role;

-- Operator-owned ingestion only; never grant table access to web roles.
-- Hashes and profile evidence must be produced by a separately approved trusted
-- verifier that read these immutable object versions; SQL checks identity only.
create function sbuild_private.check_work_photo_lineage()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if TG_OP <> 'INSERT' then
    raise exception 'Photo lineage is immutable' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.sbuild_work_photos s
    join public.sbuild_work_photos d on d.id = new.derivative_photo_id
    join storage.buckets b on b.id = 'sbuild-work-photos' and b.public is false and b.versioning_status = 'ENABLED'
    join storage.objects so on so.bucket_id = b.id and so.name = s.storage_path
    join storage.objects do_ on do_.bucket_id = 'sbuild-work-photos' and do_.name = d.storage_path
    where s.id = new.source_photo_id
      and s.project_id = new.project_id and d.project_id = new.project_id
      and s.report_id = new.report_id and d.report_id = new.report_id
      and so.id = new.source_object_id and do_.id = new.derivative_object_id
      and so.version = new.source_version and do_.version = new.derivative_version
      and so.is_versioned is true and do_.is_versioned is true
      and so.archived_at is null and do_.archived_at is null
      and so.is_delete_marker is false and do_.is_delete_marker is false
  ) then
    raise exception 'Photo lineage object identity or scope does not match' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function sbuild_private.check_work_photo_lineage() from public, anon, authenticated, service_role;
create trigger check_work_photo_lineage before insert or update or delete
on sbuild_private.work_photo_lineage for each row execute function sbuild_private.check_work_photo_lineage();
commit;
