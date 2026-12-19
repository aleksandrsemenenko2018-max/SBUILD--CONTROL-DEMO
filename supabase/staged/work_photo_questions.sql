-- Apply after work_photo_evidence.sql. Questions are separate from evidentiary photos.
begin;

create table public.sbuild_work_photo_questions (
  id uuid primary key,
  photo_id uuid not null references public.sbuild_work_photos(id),
  x numeric not null check (x between 0 and 1),
  y numeric not null check (y between 0 and 1),
  width numeric,
  height numeric,
  note text not null check (char_length(btrim(note, E' \t\n\r')) between 1 and 2000),
  created_by uuid not null references public.sbuild_profiles(user_id),
  created_at timestamptz not null default statement_timestamp(),
  check ((width is null and height is null) or (
    width is not null and height is not null and width > 0 and height > 0
    and x + width <= 1 and y + height <= 1
  ))
);
create index work_photo_questions_photo_idx on public.sbuild_work_photo_questions(photo_id, created_at, id);

create function sbuild_private.can_access_work_photo_questions(p_photo_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sbuild_work_photos photo
    where photo.id = p_photo_id
      and sbuild_private.can_access_work_photo(photo.project_id, photo.report_id, false) is true
  ) and exists (
    select 1 from public.sbuild_profiles profile
    where profile.user_id = (select auth.uid()) and profile.active
      and profile.role in ('owner','technical_director','commercial_director','foreman','brigadier','worker','accountant')
  )
$$;
revoke execute on function sbuild_private.can_access_work_photo_questions(uuid)
  from public, anon, authenticated, service_role;
grant execute on function sbuild_private.can_access_work_photo_questions(uuid) to authenticated;

alter table public.sbuild_work_photo_questions enable row level security;
revoke all on public.sbuild_work_photo_questions from public, anon, authenticated, service_role;
grant select on public.sbuild_work_photo_questions to authenticated;
create policy work_photo_questions_read on public.sbuild_work_photo_questions for select to authenticated using (
  sbuild_private.can_access_work_photo_questions(photo_id)
);

create function public.sbuild_add_work_photo_question(
  p_question_id uuid, p_photo_id uuid, p_x numeric, p_y numeric, p_note text,
  p_width numeric default null, p_height numeric default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  clean_note text := btrim(replace(p_note, E'\r\n', E'\n'), E' \t\n\r');
  saved public.sbuild_work_photo_questions%rowtype;
begin
  if actor is null or sbuild_private.can_access_work_photo_questions(p_photo_id) is distinct from true then
    raise insufficient_privilege using message = 'The private work photo is unavailable';
  end if;
  if p_question_id is null
    or p_x is null or p_x not between 0 and 1 or p_y is null or p_y not between 0 and 1
    or (p_width is null) <> (p_height is null)
    or p_width is not null and (p_width <= 0 or p_height <= 0 or p_x + p_width > 1 or p_y + p_height > 1)
    or clean_note is null or char_length(clean_note) not between 1 and 2000
    or replace(replace(clean_note, chr(10), ''), chr(9), '') ~ '[[:cntrl:]]' then
    raise invalid_parameter_value using message = 'Provide a point or rectangle within the photo and a plain question';
  end if;

  insert into public.sbuild_work_photo_questions (id, photo_id, x, y, width, height, note, created_by)
  values (p_question_id, p_photo_id, p_x, p_y, p_width, p_height, clean_note, actor)
  on conflict (id) do nothing;
  select * into strict saved from public.sbuild_work_photo_questions where id = p_question_id;
  if (saved.photo_id, saved.x, saved.y, saved.width, saved.height, saved.note, saved.created_by)
    is distinct from (p_photo_id, p_x, p_y, p_width, p_height, clean_note, actor) then
    raise unique_violation using message = 'This question ID is already used for different details';
  end if;
  return saved.id;
end;
$$;

revoke execute on function public.sbuild_add_work_photo_question(uuid,uuid,numeric,numeric,text,numeric,numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_add_work_photo_question(uuid,uuid,numeric,numeric,text,numeric,numeric)
  to authenticated;

notify pgrst, 'reload schema';
commit;
