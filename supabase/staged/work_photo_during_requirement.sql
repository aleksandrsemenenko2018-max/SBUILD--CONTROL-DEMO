-- Apply after photo_requirements_control.sql and work_photo_evidence.sql.
begin;

-- Preserve legacy requirements. New reports inherit the new requirement from the
-- existing default-rule trigger, whose INSERT leaves this column to its default.
alter table public.sbuild_work_photo_requirements
  add column required_during boolean not null default false;
alter table public.sbuild_work_photo_requirements
  alter column required_during set default true;

create function sbuild_private.set_work_photo_requirements_with_during(
  rid uuid, before_required boolean, after_required boolean, hidden_required boolean,
  recheck_required boolean, during_required boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  old_during boolean;
begin
  if during_required is null then
    raise check_violation using message = 'The during-work photo flag is required';
  end if;
  -- The existing function authorizes the manager, locks the report and audits any
  -- changes to the other photo requirements in the same transaction.
  perform sbuild_private.set_work_photo_requirements(rid, before_required, after_required, hidden_required, recheck_required);
  select rule.required_during into strict old_during
  from public.sbuild_work_photo_requirements rule where rule.report_id = rid;
  if old_during = during_required then return; end if;

  update public.sbuild_work_photo_requirements rule
  set required_during = during_required where rule.report_id = rid;
  insert into public.sbuild_audit_log (actor_id, entity_table, entity_id, action, details)
  values ((select auth.uid()), 'sbuild_work_photo_requirements', rid, 'update',
    jsonb_build_object('previous', jsonb_build_object('required_during', old_during),
      'current', jsonb_build_object('required_during', during_required)));
end;
$$;

create function public.sbuild_set_work_photo_requirements(
  p_report_id uuid, p_required_before boolean, p_required_after boolean, p_hidden_work boolean,
  p_requires_recheck boolean, p_required_during boolean
) returns void language sql security invoker set search_path = '' as $$
  select sbuild_private.set_work_photo_requirements_with_during(
    p_report_id, p_required_before, p_required_after, p_hidden_work, p_requires_recheck, p_required_during
  )
$$;
revoke execute on function sbuild_private.set_work_photo_requirements_with_during(uuid, boolean, boolean, boolean, boolean, boolean),
  public.sbuild_set_work_photo_requirements(uuid, boolean, boolean, boolean, boolean, boolean)
  from public, anon, service_role;
grant execute on function sbuild_private.set_work_photo_requirements_with_during(uuid, boolean, boolean, boolean, boolean, boolean),
  public.sbuild_set_work_photo_requirements(uuid, boolean, boolean, boolean, boolean, boolean)
  to authenticated;

create function sbuild_private.require_during_work_photo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'owner_approved' then return new; end if;
  if tg_op = 'INSERT' then
    raise check_violation using message = 'Create the work report and register its evidence before final approval';
  end if;
  if old.status is distinct from new.status and exists (
    select 1 from public.sbuild_work_photo_requirements rule
    where rule.report_id = new.id and rule.required_during
  ) and not exists (
    select 1 from public.sbuild_work_photos photo
    where photo.report_id = new.id and photo.project_id = new.project_id and photo.stage = 'during'
  ) then
    raise check_violation using message = 'A registered during-work photo is required for final approval';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.require_during_work_photo() from public, anon, authenticated, service_role;
create trigger require_during_work_photo before insert or update of status on public.sbuild_work_reports
  for each row execute function sbuild_private.require_during_work_photo();

notify pgrst, 'reload schema';
commit;
