create role anon;
create role authenticated;
create role service_role;
create role authenticator;
create schema auth;
create schema storage;
create schema sbuild_private;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(current_setting('request.jwt.claims',true),'{}')::jsonb$$;
create table public.sbuild_profiles(user_id uuid primary key, role text not null,active boolean not null,full_name text);
create table public.sbuild_projects(id uuid primary key);
create table public.sbuild_project_members(project_id uuid references public.sbuild_projects,user_id uuid references public.sbuild_profiles,primary key(project_id,user_id));
create table public.sbuild_history(project_id uuid, author uuid);
create table storage.objects(bucket_id text,name text);
create function sbuild_private.is_owner() returns boolean language sql stable security definer as $$select exists(select from public.sbuild_profiles where user_id=auth.uid() and active and role='owner')$$;
create function sbuild_private.can_access_project(pid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select sbuild_private.is_owner() or exists(select from public.sbuild_project_members m join public.sbuild_profiles p on p.user_id=m.user_id where p.active and m.project_id=pid and m.user_id=auth.uid())
$$;
create function public.test_rpc(p uuid) returns boolean language sql security definer as $$select sbuild_private.can_access_project(p)$$;
alter table public.sbuild_profiles enable row level security;
alter table public.sbuild_project_members enable row level security;
alter table public.sbuild_projects enable row level security;
alter table public.sbuild_history enable row level security;
alter table storage.objects enable row level security;
create policy own on public.sbuild_profiles for all to authenticated using(user_id=auth.uid());
create policy own on public.sbuild_project_members for all to authenticated using(user_id=auth.uid());
create policy projects on public.sbuild_projects for select to authenticated using(sbuild_private.can_access_project(id));
create policy history on public.sbuild_history for select to authenticated using(sbuild_private.can_access_project(project_id));
-- Deliberately bypass the helper in this legacy file policy.
create policy files on storage.objects for all to authenticated using(exists(select from public.sbuild_project_members where project_id::text=split_part(name,'/',1) and user_id=auth.uid()) or sbuild_private.is_owner());
grant usage on schema auth,storage,sbuild_private to authenticated,anon;
grant select on all tables in schema public,storage to authenticated;
grant insert,update,delete on public.sbuild_profiles,public.sbuild_project_members,storage.objects to authenticated;
