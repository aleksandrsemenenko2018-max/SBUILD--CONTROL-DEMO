-- Apply after attendance_weekly_payroll.sql. Existing attendance values retain their meaning.
begin;

alter table public.sbuild_attendance_daily
  add column day_off boolean not null default false,
  add constraint sbuild_attendance_day_off_absent check (not day_off or present is false);
grant select (day_off) on public.sbuild_attendance_daily to authenticated;

create function sbuild_private.record_classified_attendance(
  pid uuid, worker uuid, day date, was_present boolean, p_day_off boolean, reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  attendance_id uuid;
  recorded_day_off boolean;
  normalized_reason text := btrim(coalesce(reason, ''));
begin
  if actor is null or sbuild_private.can_manage_project(pid) is distinct from true then
    raise insufficient_privilege using message = 'Only a project manager can record attendance';
  end if;
  if day is null or not isfinite(day) or day > timezone('Europe/Kyiv', clock_timestamp())::date
    or was_present is null or (was_present and p_day_off) or char_length(normalized_reason) > 1000 then
    raise check_violation using message = 'Invalid attendance date, classification or note';
  end if;
  if not exists (select 1 from sbuild_private.work_assignment_roster(pid) member where member.user_id = worker) then
    raise check_violation using message = 'Attendance requires an active project member';
  end if;

  -- The legacy false value cannot distinguish an absence from a recorded day off.
  insert into public.sbuild_attendance_daily as attendance (
    project_id, worker_id, work_date, present, day_off, notes, created_by
  ) values (pid, worker, day, was_present, coalesce(p_day_off, false), normalized_reason, actor)
  on conflict (project_id, worker_id, work_date) do update set
    present = excluded.present,
    day_off = coalesce(p_day_off, not excluded.present and attendance.day_off),
    notes = excluded.notes, updated_at = clock_timestamp()
  where (attendance.present, attendance.day_off, attendance.notes) is distinct from
    (excluded.present, coalesce(p_day_off, not excluded.present and attendance.day_off), excluded.notes)
  returning id, day_off into attendance_id, recorded_day_off;
  if attendance_id is null then return; end if;

  insert into public.sbuild_audit_log(actor_id, entity_table, entity_id, action, details)
  values (actor, 'sbuild_attendance_daily', attendance_id, 'update', jsonb_build_object(
    'project_id', pid, 'worker_id', worker, 'work_date', day, 'present', was_present,
    'status', case when was_present then 'present' when recorded_day_off then 'day_off' else 'absent' end));
end;
$$;
revoke execute on function sbuild_private.record_classified_attendance(uuid, uuid, date, boolean, boolean, text)
  from public, anon, authenticated, service_role;

create or replace function sbuild_private.record_daily_attendance(
  pid uuid, worker uuid, day date, was_present boolean, reason text
) returns void language sql security definer set search_path = '' as $$
  select sbuild_private.record_classified_attendance(pid, worker, day, was_present, null, reason)
$$;

create function public.sbuild_record_daily_attendance_status(
  p_project_id uuid, p_worker_id uuid, p_date date, p_status text, p_note text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status is null or p_status not in ('present', 'absent', 'day_off') then
    raise check_violation using message = 'Select present, absent or day off';
  end if;
  perform sbuild_private.record_classified_attendance(p_project_id, p_worker_id, p_date,
    p_status = 'present', p_status = 'day_off', p_note);
end;
$$;
revoke execute on function public.sbuild_record_daily_attendance_status(uuid, uuid, date, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_record_daily_attendance_status(uuid, uuid, date, text, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
