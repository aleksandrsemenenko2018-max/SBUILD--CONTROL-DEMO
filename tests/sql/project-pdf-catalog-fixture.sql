-- Apply after work-assignments-fixture.sql and zone_hierarchy.sql in a disposable database.
begin;
do $$
begin
  if to_regnamespace('storage') is not null or to_regclass('public.sbuild_project_members') is null then
    raise exception 'Use the disposable project membership fixture';
  end if;
end
$$;

create function sbuild_private.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sbuild_profiles profile
    where profile.user_id = (select auth.uid()) and profile.role = 'owner' and profile.active
  )
$$;

create schema storage;
grant usage on schema storage to anon, authenticated;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  bucket_id text not null, name text not null, owner_id text, owner uuid, metadata jsonb,
  primary key (bucket_id, name), foreign key (bucket_id) references storage.buckets(id)
);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated;
-- Deliberately overbroad existing policy, as can occur in the shared storage table.
create policy legacy_object_access on storage.objects for all to anon, authenticated using (true) with check (true);
insert into storage.buckets (id,name,public) values ('unrelated-bucket','unrelated-bucket',false);
commit;
