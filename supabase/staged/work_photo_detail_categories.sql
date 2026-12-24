begin;

alter table public.sbuild_work_photos drop constraint sbuild_work_photos_evidence_subject_check;
alter table public.sbuild_work_photos add constraint sbuild_work_photos_evidence_subject_check
  check (evidence_subject in ('electrical_wiring','plumbing_communications','waterproofing','corner','joint','abutment'));

create or replace function public.sbuild_register_work_photo_v2(
  p_report_id uuid,p_storage_path text,p_stage text,p_note text,p_subject text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existing_id uuid;
  previous_subject text;
  registered_id uuid;
begin
  if p_subject is null or p_subject not in ('electrical_wiring','plumbing_communications','waterproofing','corner','joint','abutment') then
    raise invalid_parameter_value using message = 'Select a supported photo evidence subject';
  end if;
  -- Coordinate with all registrations through the existing report row lock.
  perform 1 from public.sbuild_work_reports report
  where report.id = p_report_id and (select auth.uid()) is not null
    and sbuild_private.can_access_work_photo(report.project_id,report.id,false)
  for no key update;
  if not found then raise insufficient_privilege using message = 'The work report is unavailable'; end if;

  select photo.id,photo.evidence_subject into existing_id,previous_subject
  from public.sbuild_work_photos photo where photo.storage_path = p_storage_path and photo.report_id = p_report_id;
  registered_id := sbuild_private.register_work_photo(p_report_id,p_storage_path,p_stage,p_note);
  if existing_id is null then
    update public.sbuild_work_photos set evidence_subject = p_subject where id = registered_id;
  elsif previous_subject is distinct from p_subject then
    raise unique_violation using message = 'An existing photo evidence subject cannot be changed';
  end if;
  return registered_id;
end;
$$;

commit;
