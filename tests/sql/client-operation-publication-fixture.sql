-- Subset of weekly_payroll_review.sql used by the isolated snapshot fixture.
create table sbuild_private.payroll_project_access (
  project_id uuid not null references public.sbuild_projects(id),
  user_id uuid not null references public.sbuild_profiles(user_id),
  duty text not null check (duty in ('accountant', 'approver')),
  primary key (project_id, user_id)
);

create function sbuild_private.payroll_duty(pid uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select case when profile.role = 'owner' then 'director' else access.duty end
  from public.sbuild_profiles profile
  left join sbuild_private.payroll_project_access access
    on access.project_id = pid and access.user_id = profile.user_id
  where profile.user_id = (select auth.uid()) and profile.active
    and (profile.role = 'owner' or exists (
      select 1 from public.sbuild_project_members member
      where member.project_id = pid and member.user_id = profile.user_id
    ))
$$;


create table public.sbuild_work_photos (
  report_id uuid not null references public.sbuild_work_reports(id),
  project_id uuid not null references public.sbuild_projects(id),
  stage text not null,
  storage_path text not null
);
