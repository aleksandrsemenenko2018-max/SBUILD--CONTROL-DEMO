-- Run after work_assignments.sql, photo_requirements_control.sql and work_photo_evidence.sql.
begin;

create table public.sbuild_work_photo_rechecks (
  report_id uuid primary key references public.sbuild_work_reports(id),
  project_id uuid not null references public.sbuild_projects(id),
  next_assignment_id uuid not null references public.sbuild_work_assignments(id),
  reviewer_id uuid not null references public.sbuild_profiles(user_id),
  assigned_by uuid not null references public.sbuild_profiles(user_id),
  status text not null default 'pending' check (status in ('pending', 'submitted', 'changes_requested', 'accepted')),
  photo_id uuid references public.sbuild_work_photos(id),
  review_note text not null default '' check (char_length(review_note) <= 1000),
  assigned_at timestamptz not null default now(),
  reviewed_by uuid references public.sbuild_profiles(user_id),
  reviewed_at timestamptz,
  check ((status = 'pending') = (photo_id is null)),
  check ((status in ('changes_requested', 'accepted')) = (reviewed_at is not null and reviewed_by is not null))
);
create index work_photo_recheck_reviewer_idx on public.sbuild_work_photo_rechecks(reviewer_id, project_id);
create index work_photo_recheck_assignment_idx on public.sbuild_work_photo_rechecks(next_assignment_id);
alter table public.sbuild_work_photo_rechecks enable row level security;
revoke all on public.sbuild_work_photo_rechecks from public, anon, authenticated;
grant select on public.sbuild_work_photo_rechecks to authenticated;
create policy work_photo_recheck_read on public.sbuild_work_photo_rechecks
  for select to authenticated using (
    sbuild_private.can_manage_project(project_id)
    or (reviewer_id = (select auth.uid()) and sbuild_private.can_access_project(project_id))
  );

create function sbuild_private.assign_work_photo_recheck(rid uuid, assignment_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  source public.sbuild_work_reports%rowtype;
  next_task public.sbuild_work_assignments%rowtype;
  existing public.sbuild_work_photo_rechecks%rowtype;
begin
  select * into source from public.sbuild_work_reports r
  where r.id = rid and actor is not null and sbuild_private.can_manage_project(r.project_id)
  for no key update;
  if not found then raise insufficient_privilege using message = 'Only a project manager can assign a recheck'; end if;
  select * into existing from public.sbuild_work_photo_rechecks r where r.report_id = rid;
  if source.status = 'owner_approved' or (existing.report_id is null and not exists (
    select 1 from public.sbuild_work_photo_requirements rule
    where rule.report_id = rid and rule.hidden_work and rule.requires_recheck
  )) then
    raise check_violation using message = 'The open report must require a hidden-work recheck';
  end if;
  if existing.next_assignment_id = assignment_id then return; end if;
  if existing.status in ('submitted', 'accepted') then
    raise check_violation using message = 'A submitted or accepted recheck cannot be reassigned';
  end if;
  select * into next_task from public.sbuild_work_assignments a
  where a.id = assignment_id and a.project_id = source.project_id and a.zone_id = source.zone_id
    and a.assigned_to <> source.worker_id and a.status in ('assigned', 'in_progress');
  if not found or not exists (
    select 1 from public.sbuild_project_members m join public.sbuild_profiles p on p.user_id = m.user_id
    where m.project_id = source.project_id and m.user_id = next_task.assigned_to and p.active
  ) then
    raise check_violation using message = 'Select an active successor specialist in the same project and zone';
  end if;
  insert into public.sbuild_work_photo_rechecks (report_id, project_id, next_assignment_id, reviewer_id, assigned_by)
  values (rid, source.project_id, assignment_id, next_task.assigned_to, actor)
  on conflict (report_id) do update set
    next_assignment_id = excluded.next_assignment_id, reviewer_id = excluded.reviewer_id,
    assigned_by = excluded.assigned_by, assigned_at = statement_timestamp(), status = 'pending',
    photo_id = null, review_note = '', reviewed_by = null, reviewed_at = null;

  insert into public.sbuild_audit_log (actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_work_photo_rechecks', rid, 'assign',
    jsonb_build_object('previous_assignment_id', existing.next_assignment_id, 'next_assignment_id', assignment_id,
      'reviewer_id', next_task.assigned_to));
end;
$$;

create function sbuild_private.can_access_work_recheck_object(path text, for_upload boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sbuild_work_photo_rechecks r
    join public.sbuild_work_reports report on report.id = r.report_id
    join public.sbuild_work_assignments a on a.id = r.next_assignment_id
    where r.project_id::text = split_part(path, '/', 1) and r.report_id::text = split_part(path, '/', 2)
      and r.reviewer_id = (select auth.uid()) and sbuild_private.can_access_project(r.project_id)
      and report.project_id = r.project_id and a.project_id = r.project_id and a.zone_id = report.zone_id
      and a.assigned_to = r.reviewer_id and a.assigned_to <> report.worker_id and a.status <> 'cancelled'
      and (not for_upload or (
        r.status in ('pending', 'changes_requested') and report.status <> 'owner_approved'
        and exists (select 1 from public.sbuild_work_photos photo
          where photo.report_id = r.report_id and photo.stage = 'hidden_before_close')
      ))
  )
$$;
revoke execute on function sbuild_private.can_access_work_recheck_object(text, boolean) from public, anon;
grant execute on function sbuild_private.can_access_work_recheck_object(text, boolean) to authenticated;

create policy assigned_recheck_object_read on storage.objects
  for select to authenticated using (
    bucket_id = 'sbuild-work-photos' and coalesce(owner_id, owner::text) = (select auth.uid())::text
    and sbuild_private.can_access_work_recheck_object(name, false)
  );
alter policy report_photo_object_read on storage.objects using (
  bucket_id <> 'sbuild-work-photos' or sbuild_private.can_access_work_photo_path(name, false)
  or (coalesce(owner_id, owner::text) = (select auth.uid())::text and sbuild_private.can_access_work_recheck_object(name, false))
);
create policy assigned_recheck_object_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'sbuild-work-photos' and coalesce(owner_id, owner::text) = (select auth.uid())::text
    and sbuild_private.can_access_work_recheck_object(name, true)
  );
alter policy report_photo_object_insert on storage.objects with check (
  bucket_id <> 'sbuild-work-photos' or (
    name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    and (sbuild_private.can_access_work_photo_path(name, true)
      or (coalesce(owner_id, owner::text) = (select auth.uid())::text and sbuild_private.can_access_work_recheck_object(name, true)))
  )
);

create function sbuild_private.enforce_work_recheck_uploader()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.stage = 'hidden_recheck' and not exists (
    select 1 from public.sbuild_work_photo_rechecks r
    where r.report_id = new.report_id and r.project_id = new.project_id
      and r.reviewer_id = new.uploaded_by and r.status in ('pending', 'changes_requested')
      and new.uploaded_by = (select auth.uid())
      and sbuild_private.can_access_work_recheck_object(new.storage_path, true)
  ) then
    raise insufficient_privilege using message = 'Only the assigned successor can register a recheck photo';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_work_recheck_uploader() from public, anon, authenticated;
create trigger sbuild_enforce_work_recheck_uploader before insert on public.sbuild_work_photos
  for each row execute function sbuild_private.enforce_work_recheck_uploader();

create function sbuild_private.submit_work_photo_recheck(rid uuid, path text, note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  source public.sbuild_work_reports%rowtype;
  recheck public.sbuild_work_photo_rechecks%rowtype;
  proof_id uuid;
  normalized_note text := btrim(coalesce(note, ''));
begin
  select * into source from public.sbuild_work_reports r where r.id = rid
    and exists (select 1 from public.sbuild_work_photo_rechecks x
      where x.report_id = r.id and x.reviewer_id = actor and sbuild_private.can_access_project(x.project_id))
    for no key update;
  if not found then raise insufficient_privilege using message = 'You are not assigned to this recheck'; end if;
  select * into recheck from public.sbuild_work_photo_rechecks r where r.report_id = rid and r.reviewer_id = actor;
  if not found then raise insufficient_privilege using message = 'You are not assigned to this recheck'; end if;

  if recheck.status in ('submitted', 'accepted') and exists (select 1 from public.sbuild_work_photos proof
    where proof.id = recheck.photo_id and proof.storage_path = path and proof.note = normalized_note) then
    return recheck.photo_id;
  end if;
  if not sbuild_private.can_access_work_recheck_object(path, true) then
    raise check_violation using message = 'The recheck is unavailable or the original photo is missing';
  end if;
  if path is null or path !~ ('^' || source.project_id::text || '/' || rid::text ||
      '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
    or char_length(normalized_note) > 1000 or not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'sbuild-work-photos' and o.name = path and coalesce(o.owner_id, o.owner::text) = actor::text
        and (case when o.metadata->>'size' ~ '^[0-9]{1,8}$' then (o.metadata->>'size')::numeric end) between 1 and 15728640
        and o.metadata->>'mimetype' = case split_part(split_part(path, '/', 3), '.', 2)
          when 'jpg' then 'image/jpeg' when 'png' then 'image/png' when 'webp' then 'image/webp' end
  ) then
    raise check_violation using message = 'An owned JPG, PNG or WebP object up to 15 MB is required';
  end if;

  insert into public.sbuild_work_photos (project_id, report_id, zone_id, uploaded_by, stage, storage_path, note)
  values (source.project_id, rid, source.zone_id, actor, 'hidden_recheck', path, normalized_note)
  returning id into proof_id;

  update public.sbuild_work_photo_rechecks set status = 'submitted', photo_id = proof_id,
    review_note = '', reviewed_by = null, reviewed_at = null where report_id = rid;
  insert into public.sbuild_audit_log (actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_work_photo_rechecks', rid, 'submit', jsonb_build_object('photo_id', proof_id));
  return proof_id;
end;
$$;

create function sbuild_private.review_work_photo_recheck(rid uuid, expected_photo uuid, accept boolean, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  source_status text;
  current_recheck public.sbuild_work_photo_rechecks%rowtype;
  next_status text;
  normalized_note text := btrim(coalesce(note, ''));
begin
  select r.status into source_status from public.sbuild_work_reports r where r.id = rid and actor is not null
    and sbuild_private.can_manage_project(r.project_id) for no key update;
  if not found then raise insufficient_privilege using message = 'Only a project manager can review the recheck'; end if;
  if accept is null or expected_photo is null or char_length(normalized_note) > 1000 or (not accept and normalized_note = '') then
    raise check_violation using message = 'Select the current photo and give a reason when returning it';
  end if;
  next_status := case when accept then 'accepted' else 'changes_requested' end;
  select * into current_recheck from public.sbuild_work_photo_rechecks r where r.report_id = rid;
  if current_recheck.reviewer_id = actor then
    raise insufficient_privilege using message = 'The photo author cannot review their own recheck';
  end if;
  if current_recheck.status = next_status and current_recheck.photo_id = expected_photo
    and current_recheck.reviewed_by = actor and current_recheck.review_note = normalized_note then return;
  end if;
  if source_status = 'owner_approved' or current_recheck.status is distinct from 'submitted'
    or current_recheck.photo_id is distinct from expected_photo then
    raise check_violation using message = 'The submitted recheck changed; reload before reviewing';
  end if;
  if accept and not exists (select 1 from public.sbuild_work_assignments a
    where a.id = current_recheck.next_assignment_id and a.status <> 'cancelled') then
    raise check_violation using message = 'A recheck cannot be accepted after the successor task was cancelled';
  end if;
  update public.sbuild_work_photo_rechecks set status = next_status, review_note = normalized_note,
    reviewed_by = actor, reviewed_at = statement_timestamp() where report_id = rid;
  insert into public.sbuild_audit_log (actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_work_photo_rechecks', rid, next_status,
    jsonb_build_object('photo_id', expected_photo, 'note', normalized_note));
end;
$$;

create function sbuild_private.require_accepted_work_photo_recheck()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if row(old.project_id, old.zone_id, old.worker_id) is distinct from row(new.project_id, new.zone_id, new.worker_id)
    and exists (select 1 from public.sbuild_work_photo_rechecks r where r.report_id = old.id) then
    raise check_violation using message = 'A report linked to a recheck cannot change its project, zone or author';
  end if;
  if new.status = 'owner_approved' and old.status is distinct from new.status
    and (
      exists (select 1 from public.sbuild_work_photo_requirements rule where rule.report_id = new.id and rule.requires_recheck)
      or exists (select 1 from public.sbuild_work_photo_rechecks r where r.report_id = new.id)
    )
    and not exists (select 1 from public.sbuild_work_photo_rechecks r join public.sbuild_work_photos p on p.id = r.photo_id
      where r.report_id = new.id and r.status = 'accepted' and p.report_id = new.id and p.project_id = new.project_id
        and p.stage = 'hidden_recheck' and p.uploaded_by = r.reviewer_id and r.reviewer_id <> new.worker_id) then
    raise check_violation using message = 'The successor’s hidden-work photo must be approved before final closure';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.require_accepted_work_photo_recheck() from public, anon, authenticated;
create trigger sbuild_require_accepted_work_photo_recheck before update of project_id, zone_id, worker_id, status on public.sbuild_work_reports
  for each row execute function sbuild_private.require_accepted_work_photo_recheck();

create function public.sbuild_assign_work_photo_recheck(p_report_id uuid, p_next_assignment_id uuid)
returns void language sql security invoker set search_path = '' as $$
  select sbuild_private.assign_work_photo_recheck(p_report_id, p_next_assignment_id)
$$;
create function public.sbuild_submit_work_photo_recheck(p_report_id uuid, p_storage_path text, p_note text)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.submit_work_photo_recheck(p_report_id, p_storage_path, p_note)
$$;
create function public.sbuild_review_work_photo_recheck(p_report_id uuid, p_photo_id uuid, p_accept boolean, p_note text)
returns void language sql security invoker set search_path = '' as $$
  select sbuild_private.review_work_photo_recheck(p_report_id, p_photo_id, p_accept, p_note)
$$;
revoke execute on function sbuild_private.assign_work_photo_recheck(uuid, uuid),
  sbuild_private.submit_work_photo_recheck(uuid, text, text),
  sbuild_private.review_work_photo_recheck(uuid, uuid, boolean, text),
  public.sbuild_assign_work_photo_recheck(uuid, uuid),
  public.sbuild_submit_work_photo_recheck(uuid, text, text),
  public.sbuild_review_work_photo_recheck(uuid, uuid, boolean, text) from public, anon;
grant execute on function sbuild_private.assign_work_photo_recheck(uuid, uuid),
  sbuild_private.submit_work_photo_recheck(uuid, text, text),
  sbuild_private.review_work_photo_recheck(uuid, uuid, boolean, text),
  public.sbuild_assign_work_photo_recheck(uuid, uuid),
  public.sbuild_submit_work_photo_recheck(uuid, text, text),
  public.sbuild_review_work_photo_recheck(uuid, uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
commit;
