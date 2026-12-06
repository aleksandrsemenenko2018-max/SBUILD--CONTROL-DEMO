-- Stage after quality_report_link.sql. Existing approved rows remain historical evidence.
begin;

alter table public.sbuild_quality_checklists
  add column submitted_by uuid references public.sbuild_profiles(user_id),
  add column reviewed_by uuid references public.sbuild_profiles(user_id),
  add column reviewed_at timestamptz,
  add column review_note text check (char_length(review_note) between 1 and 1000);

create table public.sbuild_quality_checklist_review_events (
  id bigint generated always as identity primary key,
  checklist_id uuid not null references public.sbuild_quality_checklists(id),
  actor_id uuid not null references public.sbuild_profiles(user_id),
  from_status text,
  to_status text not null check (to_status in ('submitted','approved','returned')),
  items jsonb not null,
  note text,
  changed_at timestamptz not null default clock_timestamp()
);
create index sbuild_quality_checklist_review_events_checklist_idx
  on public.sbuild_quality_checklist_review_events(checklist_id,id);
alter table public.sbuild_quality_checklist_review_events enable row level security;
revoke all on public.sbuild_quality_checklist_review_events from public,anon,authenticated;
grant select on public.sbuild_quality_checklist_review_events to authenticated;
create policy quality_checklist_review_event_read on public.sbuild_quality_checklist_review_events
  for select to authenticated using (exists (
    select 1 from public.sbuild_quality_checklists checklist where checklist.id = checklist_id
  ));

create function sbuild_private.is_linked_checklist_report_author(pid uuid,rid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select sbuild_private.can_access_project(pid) is true and exists (
    select 1 from public.sbuild_work_reports report
    where report.id = rid and report.project_id = pid and report.worker_id = (select auth.uid())
  )
$$;
revoke execute on function sbuild_private.is_linked_checklist_report_author(uuid,uuid) from public,anon;
grant execute on function sbuild_private.is_linked_checklist_report_author(uuid,uuid) to authenticated;
create policy quality_assigned_report_author_update on public.sbuild_quality_checklists
  for update to authenticated
  using (status in ('draft','returned') and sbuild_private.is_linked_checklist_report_author(project_id,report_id))
  with check (status in ('draft','submitted') and sbuild_private.is_linked_checklist_report_author(project_id,report_id));

create function sbuild_private.enforce_quality_checklist_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  report_author uuid;
  can_manage boolean;
begin
  if tg_op = 'DELETE' then
    if old.status is distinct from 'draft' then
      raise check_violation using message = 'Submitted quality evidence cannot be deleted';
    end if;
    return old;
  end if;
  if actor is null or sbuild_private.can_access_project(new.project_id) is distinct from true then
    raise insufficient_privilege using message = 'Checklist project access is required';
  end if;
  if jsonb_typeof(new.items) is distinct from 'array' then
    raise check_violation using message = 'Quality evidence must be an array';
  end if;
  if jsonb_array_length(new.items) not between 1 and 200 or exists (
    select 1 from jsonb_array_elements(new.items) item
    where jsonb_typeof(item) is distinct from 'object'
      or jsonb_typeof(item->'text') is distinct from 'string'
      or char_length(btrim(item->>'text')) not between 1 and 500
      or jsonb_typeof(item->'done') is distinct from 'boolean'
  ) then
    raise check_violation using message = 'Enter one or more valid checklist items';
  end if;

  if tg_op = 'INSERT' then
    if new.created_by is distinct from actor or new.status not in ('draft','submitted') or new.status is null
      or new.submitted_by is not null or new.reviewed_by is not null or new.reviewed_at is not null or new.review_note is not null then
      raise insufficient_privilege using message = 'Register an unreviewed checklist in your name';
    end if;
    if new.status = 'submitted' then new.submitted_by := actor; end if;
    return new;
  end if;

  if row(new.id,new.project_id,new.zone_id,new.report_id,new.created_by)
    is distinct from row(old.id,old.project_id,old.zone_id,old.report_id,old.created_by) then
    raise check_violation using message = 'Checklist source and author are immutable';
  end if;
  if row(new.submitted_by,new.reviewed_by,new.reviewed_at)
    is distinct from row(old.submitted_by,old.reviewed_by,old.reviewed_at) then
    raise insufficient_privilege using message = 'Review actors are recorded by the server';
  end if;
  can_manage := sbuild_private.can_manage_project(new.project_id) is true;

  if old.status = 'submitted' and new.status in ('approved','returned') then
    if new.report_id is not null then
      select report.worker_id into report_author from public.sbuild_work_reports report
      where report.id = new.report_id and report.project_id = new.project_id for no key update;
    end if;
    if not can_manage or actor = old.submitted_by or actor = report_author then
      raise insufficient_privilege using message = 'An independent project manager must review the checklist';
    end if;
    if (to_jsonb(new) - array['status','review_note','updated_at'])
      is distinct from (to_jsonb(old) - array['status','review_note','updated_at']) then
      raise check_violation using message = 'Review cannot change the submitted evidence';
    end if;
    new.review_note := nullif(btrim(coalesce(new.review_note,'')),'');
    if new.status = 'returned' and new.review_note is null then
      raise check_violation using message = 'Enter a reason for returning the checklist';
    end if;
    if new.status = 'approved' and (old.submitted_by is null or exists (
      select 1 from jsonb_array_elements(old.items) item where item->'done' is distinct from 'true'::jsonb
    )) then
      raise check_violation using message = 'Approve only completed evidence submitted with a recorded author';
    end if;
    new.reviewed_by := actor;
    new.reviewed_at := statement_timestamp();
    return new;
  end if;

  if old.status not in ('draft','returned') or new.status is null or new.status not in ('draft','submitted') then
    raise check_violation using message = 'Submit or return the checklist before changing its evidence';
  end if;
  if not can_manage and old.created_by is distinct from actor
    and not sbuild_private.is_linked_checklist_report_author(new.project_id,new.report_id) then
    raise insufficient_privilege using message = 'Checklist access is required';
  end if;
  if new.review_note is distinct from old.review_note then
    raise insufficient_privilege using message = 'Review notes are recorded with a review action';
  end if;
  if (select jsonb_agg(item - 'done' order by ordinal)
      from jsonb_array_elements(new.items) with ordinality step(item,ordinal))
    is distinct from (select jsonb_agg(item - 'done' order by ordinal)
      from jsonb_array_elements(old.items) with ordinality step(item,ordinal)) then
    raise check_violation using message = 'Checklist steps are fixed after registration';
  end if;
  new.submitted_by := case when new.status = 'submitted' then actor end;
  new.reviewed_by := null;
  new.reviewed_at := null;
  new.review_note := null;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_quality_checklist_review() from public,anon,authenticated;
create trigger enforce_quality_checklist_review before insert or update or delete on public.sbuild_quality_checklists
  for each row execute function sbuild_private.enforce_quality_checklist_review();

create function sbuild_private.record_quality_checklist_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  previous text;
begin
  if tg_op = 'UPDATE' then previous := old.status; end if;
  if new.status in ('submitted','approved','returned') and new.status is distinct from previous then
    insert into public.sbuild_quality_checklist_review_events(checklist_id,actor_id,from_status,to_status,items,note)
    values (new.id,(select auth.uid()),previous,new.status,new.items,new.review_note);
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.record_quality_checklist_review() from public,anon,authenticated;
create trigger record_quality_checklist_review after insert or update on public.sbuild_quality_checklists
  for each row execute function sbuild_private.record_quality_checklist_review();

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.sbuild_quality_checklist_review_events from service_role;
    revoke execute on function sbuild_private.is_linked_checklist_report_author(uuid,uuid),
      sbuild_private.record_quality_checklist_review(),sbuild_private.enforce_quality_checklist_review() from service_role;
  end if;
end
$$;
notify pgrst, 'reload schema';
commit;
