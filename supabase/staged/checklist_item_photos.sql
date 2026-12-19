-- Apply after quality_checklist_review.sql and work_photo_evidence.sql.
begin;

create table public.sbuild_checklist_item_photos (
  checklist_id uuid not null references public.sbuild_quality_checklists(id),
  item_number integer not null check (item_number between 1 and 200),
  photo_id uuid not null references public.sbuild_work_photos(id),
  item_definition jsonb not null check (jsonb_typeof(item_definition) = 'object'),
  linked_by uuid not null references public.sbuild_profiles(user_id),
  linked_at timestamptz not null default statement_timestamp(),
  primary key (checklist_id, item_number, photo_id)
);
create index checklist_item_photos_photo_idx on public.sbuild_checklist_item_photos(photo_id);
alter table public.sbuild_checklist_item_photos enable row level security;
revoke all on public.sbuild_checklist_item_photos from public, anon, authenticated, service_role;
grant select on public.sbuild_checklist_item_photos to authenticated;
create policy checklist_item_photos_read on public.sbuild_checklist_item_photos for select to authenticated using (
  exists (select 1 from public.sbuild_quality_checklists checklist
    join public.sbuild_work_photos photo on photo.report_id = checklist.report_id and photo.project_id = checklist.project_id
    where checklist.id = checklist_id and photo.id = photo_id)
);

create function public.sbuild_link_checklist_item_photo(
  p_checklist_id uuid, p_item_number integer, p_photo_id uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  target public.sbuild_quality_checklists%rowtype;
  definition jsonb;
begin
  select * into target from public.sbuild_quality_checklists checklist
    where checklist.id = p_checklist_id and checklist.report_id is not null
      and sbuild_private.can_access_work_photo(checklist.project_id, checklist.report_id, false)
    for update;
  if actor is null or not found or not exists (
    select 1 from public.sbuild_work_photos photo where photo.id = p_photo_id
      and photo.project_id = target.project_id and photo.report_id = target.report_id
  ) then
    raise insufficient_privilege using message = 'Use a private photo from this exact checklist report';
  end if;
  if p_item_number is null or p_item_number not between 1 and 200 then
    raise invalid_parameter_value using message = 'Select an existing checklist step number';
  end if;
  -- Checklist review freezes the order and the definition of every registered step.
  definition := (target.items -> (p_item_number - 1)) - 'done';
  if jsonb_typeof(definition) is distinct from 'object' then
    raise invalid_parameter_value using message = 'Select an existing checklist step number';
  end if;
  if exists (select 1 from public.sbuild_checklist_item_photos link where link.checklist_id = p_checklist_id
    and link.item_number = p_item_number and link.photo_id = p_photo_id) then return true; end if;

  if target.status not in ('draft', 'returned') then
    raise check_violation using message = 'Photo evidence can be linked only before checklist submission or after return';
  end if;
  perform 1 from public.sbuild_work_reports report where report.id = target.report_id
    and report.project_id = target.project_id and report.status <> 'owner_approved' for share;
  if not found then
    raise check_violation using message = 'Finalized work cannot receive new checklist photo evidence';
  end if;
  insert into public.sbuild_checklist_item_photos(checklist_id,item_number,photo_id,item_definition,linked_by)
  values (p_checklist_id,p_item_number,p_photo_id,definition,actor);
  return true;
end;
$$;
revoke execute on function public.sbuild_link_checklist_item_photo(uuid,integer,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_link_checklist_item_photo(uuid,integer,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
