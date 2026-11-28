-- Synthetic PostgreSQL metadata and data for owner-only receipts.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end
$$;
create schema auth;
create schema storage;
create schema sbuild_private;
create function auth.uid() returns uuid stable language sql as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function storage.foldername(name text) returns text[] immutable language sql as $$
  select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1]
$$;
create table public.sbuild_projects (id uuid primary key);
create table public.sbuild_profiles (user_id uuid primary key, role text, active boolean);
create table public.sbuild_expenses (id uuid primary key, project_id uuid not null,
  description text not null, amount numeric not null, receipt_path text, incurred_on date not null);
create table storage.objects (bucket_id text, name text, primary key(bucket_id,name));
create function sbuild_private.is_owner() returns boolean stable security definer language sql set search_path = '' as $$
  select exists (select 1 from public.sbuild_profiles profile
    where profile.user_id = auth.uid() and profile.role = 'owner' and profile.active)
$$;
create function sbuild_private.can_access_project(p_id uuid) returns boolean stable language sql as $$
  select exists(select 1 from public.sbuild_projects project where project.id = p_id)
    and p_id = '00000000-0000-4000-8000-000000000001'
$$;
alter table public.sbuild_expenses enable row level security;
alter table storage.objects enable row level security;
create policy sbuild_receipts_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'sbuild-receipts' and sbuild_private.is_owner());
grant usage on schema auth,storage,sbuild_private to authenticated;
grant select on public.sbuild_projects to authenticated;
grant select (description) on public.sbuild_expenses to authenticated;
grant select,insert,delete on storage.objects to authenticated;

insert into public.sbuild_projects values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.sbuild_profiles values
  ('00000000-0000-4000-8000-000000000010','owner',true),
  ('00000000-0000-4000-8000-000000000011','owner',false),
  ('00000000-0000-4000-8000-000000000012','worker',true),
  ('00000000-0000-4000-8000-000000000013','brigadier',true),
  ('00000000-0000-4000-8000-000000000014','foreman',true),
  ('00000000-0000-4000-8000-000000000015','technical_director',true),
  ('00000000-0000-4000-8000-000000000016','accountant',true),
  ('00000000-0000-4000-8000-000000000017','designer',true),
  ('00000000-0000-4000-8000-000000000018','client',true);
insert into public.sbuild_expenses values
  ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','First purchase',20,'00000000-0000-4000-8000-000000000001/receipt.pdf','2026-11-28'),
  ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','No attachment',5,null,'2026-11-29'),
  ('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000002','Other project',700,'00000000-0000-4000-8000-000000000002/receipt.pdf','2026-11-28');
insert into storage.objects values
  ('sbuild-receipts','00000000-0000-4000-8000-000000000001/receipt.pdf'),
  ('sbuild-receipts','00000000-0000-4000-8000-000000000002/receipt.pdf'),
  ('unrelated-private','00000000-0000-4000-8000-000000000001/receipt.pdf');
