-- Only extend the disposable work assignment database created by run-isolated.sh.
begin;
do $$
begin
  if to_regclass('public.sbuild_work_photo_rechecks') is null
    or to_regclass('public.sbuild_client_report_snapshots') is not null
    or to_regclass('public.sbuild_questions') is not null then
    raise exception 'Use the disposable staged workflow database';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end;
$$;
alter table public.sbuild_projects add column name text, add column status text not null default 'active';
alter table public.sbuild_work_reports add column description text, add column unit text, add column client_rate numeric;

create table public.sbuild_questions (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  status text not null
);
create table public.sbuild_question_messages (
  question_id uuid not null references public.sbuild_questions(id),
  author_contact_id uuid
);
create table public.sbuild_issues (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  status text not null,
  assigned_to uuid
);
grant select on public.sbuild_projects, public.sbuild_work_reports, public.sbuild_questions,
  public.sbuild_question_messages to authenticated;
alter table public.sbuild_projects enable row level security;
alter table public.sbuild_work_reports enable row level security;
alter table public.sbuild_questions enable row level security;
alter table public.sbuild_question_messages enable row level security;
create policy fixture_staged_project_read on public.sbuild_projects for select to authenticated
  using (sbuild_private.can_access_project(id));
create policy fixture_staged_report_read on public.sbuild_work_reports for select to authenticated
  using (sbuild_private.can_manage_project(project_id)
    or (worker_id = (select auth.uid()) and sbuild_private.can_access_project(project_id)));
create policy fixture_staged_question_read on public.sbuild_questions for select to authenticated
  using (sbuild_private.can_access_project(project_id));
create policy fixture_staged_question_message_read on public.sbuild_question_messages for select to authenticated
  using (exists (select 1 from public.sbuild_questions q where q.id = question_id));
commit;
