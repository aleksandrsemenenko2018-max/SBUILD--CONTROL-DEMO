-- Disposable test schema adapters only; install the app's staged RLS/RPCs unchanged.
begin;
-- This suite already has the detailed photo schema. Only the publication fixture's
-- payroll lookup and attachment columns are needed, not a second photo relation.
create table sbuild_private.payroll_project_access (
  project_id uuid not null references public.sbuild_projects(id),
  user_id uuid not null references public.sbuild_profiles(user_id),
  duty text not null check (duty in ('accountant', 'approver')),
  primary key (project_id,user_id)
);
create function sbuild_private.payroll_duty(pid uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select case when p.role='owner' then 'director' else a.duty end
  from public.sbuild_profiles p left join sbuild_private.payroll_project_access a
    on a.project_id=pid and a.user_id=p.user_id
  where p.active and p.user_id=(select auth.uid()) and sbuild_private.can_access_project(pid)
$$;
create table public.sbuild_expenses (
  id uuid primary key, project_id uuid not null references public.sbuild_projects(id),
  incurred_on date not null, description text not null, amount numeric not null, receipt_path text
);
alter table public.sbuild_expenses enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1]
$$;
grant select on public.sbuild_projects to authenticated;
drop policy fixture_legacy_object_access on storage.objects;
create policy fixture_photo_bucket_base on storage.objects for all to authenticated
  using (bucket_id='sbuild-work-photos') with check (bucket_id='sbuild-work-photos');
commit;
