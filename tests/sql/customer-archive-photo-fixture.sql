-- Extend the disposable publication fixture before applying private photo access.
alter table public.sbuild_work_photos
  add column id uuid primary key default gen_random_uuid(),
  add column zone_id uuid references public.sbuild_zones(id),
  add column uploaded_by uuid references public.sbuild_profiles(user_id),
  add column note text;
alter table public.sbuild_work_photos enable row level security;

create schema storage;
create table storage.objects (
  bucket_id text not null,
  name text not null,
  owner_id text,
  owner uuid,
  metadata jsonb,
  primary key (bucket_id, name)
);
alter table storage.objects enable row level security;
