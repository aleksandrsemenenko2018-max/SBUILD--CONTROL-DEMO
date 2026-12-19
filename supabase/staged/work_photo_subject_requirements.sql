begin;

create table public.sbuild_work_photo_subject_requirements (
  report_id uuid primary key references public.sbuild_work_reports(id),
  subjects text[] not null,
  updated_by uuid not null references public.sbuild_profiles(user_id),
  updated_at timestamptz not null default statement_timestamp()
);
alter table public.sbuild_work_photo_subject_requirements enable row level security;
revoke all on public.sbuild_work_photo_subject_requirements from public, anon, authenticated, service_role;
grant select on public.sbuild_work_photo_subject_requirements to authenticated;
create policy read_work_photo_subject_requirements on public.sbuild_work_photo_subject_requirements
  for select to authenticated using (exists (
    select 1 from public.sbuild_work_reports report where report.id = sbuild_work_photo_subject_requirements.report_id
      and sbuild_private.can_access_work_photo(report.project_id,report.id,false)
  ));

create function public.sbuild_set_work_photo_subject_requirements(p_report_id uuid,p_subjects text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  report_project uuid;
  report_status text;
  normalized text[];
begin
  select report.project_id,report.status into report_project,report_status
    from public.sbuild_work_reports report where report.id = p_report_id for no key update;
  if actor is null or not found or sbuild_private.can_manage_project(report_project) is distinct from true then
    raise insufficient_privilege using message = 'Only a project manager may configure required evidence';
  end if;
  if report_status = 'owner_approved' then
    raise check_violation using message = 'Approved photo evidence requirements are immutable';
  end if;
  if p_subjects is null or cardinality(p_subjects) > 3
    or exists (select 1 from unnest(p_subjects) subject where subject is null
      or subject not in ('electrical_wiring','plumbing_communications','waterproofing')) then
    raise invalid_parameter_value using message = 'Select supported hidden photo evidence subjects';
  end if;
  select array(select distinct subject from unnest(p_subjects) subject order by subject) into normalized;
  insert into public.sbuild_work_photo_subject_requirements(report_id,subjects,updated_by)
    values (p_report_id,normalized,actor)
  on conflict (report_id) do update
    set subjects = excluded.subjects,updated_by = excluded.updated_by,updated_at = statement_timestamp()
    where sbuild_work_photo_subject_requirements.subjects is distinct from excluded.subjects;
end;
$$;
revoke execute on function public.sbuild_set_work_photo_subject_requirements(uuid,text[])
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_set_work_photo_subject_requirements(uuid,text[]) to authenticated;

create function sbuild_private.require_work_photo_subjects()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'owner_approved' and old.status is distinct from new.status and exists (
    select 1 from public.sbuild_work_photo_subject_requirements requirement
    cross join lateral unnest(requirement.subjects) subject
    where requirement.report_id = new.id and not exists (
      select 1 from public.sbuild_work_photos photo
      where photo.report_id = new.id and photo.project_id = new.project_id
        and photo.stage = 'hidden_before_close' and photo.evidence_subject = subject
    )
  ) then
    raise check_violation using message = 'Required hidden work photo subjects are missing';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.require_work_photo_subjects() from public, anon, authenticated, service_role;
create trigger require_work_photo_subjects before update of status on public.sbuild_work_reports
  for each row execute function sbuild_private.require_work_photo_subjects();

commit;
