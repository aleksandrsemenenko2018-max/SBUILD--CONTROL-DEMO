begin;

create table public.sbuild_work_photo_measurements (
  id uuid primary key,
  photo_id uuid not null references public.sbuild_work_photos(id),
  label text not null check (char_length(label) between 1 and 120),
  value numeric not null check (value > 0 and value <= 100000000 and scale(value) <= 3),
  unit text not null check (unit in ('mm','cm','m')),
  recorded_by uuid not null references public.sbuild_profiles(user_id),
  recorded_at timestamptz not null default statement_timestamp()
);
create index work_photo_measurement_photo_idx on public.sbuild_work_photo_measurements(photo_id,id);
alter table public.sbuild_work_photo_measurements enable row level security;
revoke all on public.sbuild_work_photo_measurements from public, anon, authenticated, service_role;
grant select on public.sbuild_work_photo_measurements to authenticated;
create policy work_photo_measurement_read on public.sbuild_work_photo_measurements
  for select to authenticated using (sbuild_private.can_access_work_photo_questions(photo_id));

create function public.sbuild_record_work_photo_measurement(
  p_id uuid,p_photo_id uuid,p_label text,p_value numeric,p_unit text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  clean_label text := btrim(p_label, E' \t\r\n');
  prior public.sbuild_work_photo_measurements%rowtype;
begin
  if actor is null or sbuild_private.can_access_work_photo_questions(p_photo_id) is distinct from true then
    raise insufficient_privilege using message = 'The private work photo is unavailable';
  end if;
  if p_id is null or clean_label is null or char_length(clean_label) not between 1 and 120
    or clean_label ~ '[[:cntrl:]]' or p_value is null or p_value <= 0 or p_value > 100000000
    or scale(p_value) > 3 or p_unit is null or p_unit not in ('mm','cm','m') then
    raise invalid_parameter_value using message = 'Provide an explicit dimension, unit and label';
  end if;
  select * into prior from public.sbuild_work_photo_measurements measurement where measurement.id = p_id;
  if found then
    if (prior.photo_id,prior.label,prior.value,prior.unit,prior.recorded_by)
      is distinct from (p_photo_id,clean_label,p_value,p_unit,actor) then
      raise unique_violation using message = 'Measurement ID already has different content';
    end if;
    return prior.id;
  end if;

  perform 1 from public.sbuild_work_reports report
    join public.sbuild_work_photos photo on photo.report_id = report.id and photo.project_id = report.project_id
    where photo.id = p_photo_id and report.status in ('submitted','returned','foreman_approved')
      and (report.worker_id = actor or sbuild_private.can_manage_project(report.project_id))
    for no key update of report;
  if not found then
    raise insufficient_privilege using message = 'Only the author or project manager may measure an open report photo';
  end if;
  insert into public.sbuild_work_photo_measurements(id,photo_id,label,value,unit,recorded_by)
    values(p_id,p_photo_id,clean_label,p_value,p_unit,actor) on conflict (id) do nothing;
  select * into strict prior from public.sbuild_work_photo_measurements measurement where measurement.id = p_id;
  if (prior.photo_id,prior.label,prior.value,prior.unit,prior.recorded_by)
    is distinct from (p_photo_id,clean_label,p_value,p_unit,actor) then
    raise unique_violation using message = 'Measurement ID already has different content';
  end if;
  return prior.id;
end;
$$;
revoke execute on function public.sbuild_record_work_photo_measurement(uuid,uuid,text,numeric,text)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_record_work_photo_measurement(uuid,uuid,text,numeric,text)
  to authenticated;

commit;
