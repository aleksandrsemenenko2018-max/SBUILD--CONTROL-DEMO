-- Apply after project_pdf_catalog.sql. PDF objects are never modified by remarks.
begin;

create table public.sbuild_project_pdf_remarks (
  id uuid primary key,
  pdf_id uuid not null references public.sbuild_project_pdfs(id),
  page_number integer not null check (page_number >= 1),
  x numeric not null check (x between 0 and 1),
  y numeric not null check (y between 0 and 1),
  width numeric,
  height numeric,
  zone_id uuid references public.sbuild_zones(id),
  note text not null check (char_length(btrim(note, E' \t\n\r')) between 1 and 2000),
  created_by uuid not null references public.sbuild_profiles(user_id),
  created_at timestamptz not null default statement_timestamp(),
  check ((width is null and height is null) or (
    width is not null and height is not null and width > 0 and height > 0
    and x + width <= 1 and y + height <= 1
  ))
);
create index project_pdf_remarks_page_idx
  on public.sbuild_project_pdf_remarks(pdf_id, page_number, created_at, id);

alter table public.sbuild_project_pdf_remarks enable row level security;
revoke all on public.sbuild_project_pdf_remarks from public, anon, authenticated, service_role;
grant select on public.sbuild_project_pdf_remarks to authenticated;
create policy project_pdf_remarks_read on public.sbuild_project_pdf_remarks for select to authenticated using (
  exists (select 1 from public.sbuild_project_pdfs pdf where pdf.id = pdf_id)
);

create function public.sbuild_add_project_pdf_remark(
  p_remark_id uuid, p_pdf_id uuid, p_page_number integer, p_x numeric, p_y numeric, p_note text,
  p_width numeric default null, p_height numeric default null, p_zone_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  project uuid;
  clean_note text := btrim(replace(p_note, E'\r\n', E'\n'), E' \t\n\r');
  saved public.sbuild_project_pdf_remarks%rowtype;
begin
  select pdf.project_id into project from public.sbuild_project_pdfs pdf
  where pdf.id = p_pdf_id and sbuild_private.can_view_project_pdfs(pdf.project_id) is true
    and sbuild_private.can_manage_project(pdf.project_id) is true;
  if actor is null or not found then
    raise insufficient_privilege using message = 'Only a scoped project manager may add PDF remarks';
  end if;
  if p_remark_id is null or p_page_number is null or p_page_number < 1
    or p_x is null or p_x not between 0 and 1 or p_y is null or p_y not between 0 and 1
    or (p_width is null) <> (p_height is null)
    or p_width is not null and (p_width <= 0 or p_height <= 0 or p_x + p_width > 1 or p_y + p_height > 1)
    or clean_note is null or char_length(clean_note) not between 1 and 2000
    or replace(replace(clean_note, chr(10), ''), chr(9), '') ~ '[[:cntrl:]]' then
    raise invalid_parameter_value using message = 'Provide a page, a point or rectangle within the page, and a plain remark';
  end if;
  if p_zone_id is not null then
    perform 1 from public.sbuild_zones zone where zone.id = p_zone_id and zone.project_id = project for share;
    if not found then
      raise check_violation using message = 'The remark zone must belong to the drawing project';
    end if;
  end if;

  insert into public.sbuild_project_pdf_remarks (
    id, pdf_id, page_number, x, y, width, height, zone_id, note, created_by
  ) values (
    p_remark_id, p_pdf_id, p_page_number, p_x, p_y, p_width, p_height, p_zone_id, clean_note, actor
  ) on conflict (id) do nothing;
  select * into strict saved from public.sbuild_project_pdf_remarks where id = p_remark_id;
  if (saved.pdf_id, saved.page_number, saved.x, saved.y, saved.width, saved.height, saved.zone_id,
    saved.note, saved.created_by) is distinct from
    (p_pdf_id, p_page_number, p_x, p_y, p_width, p_height, p_zone_id, clean_note, actor) then
    raise unique_violation using message = 'This remark ID is already used for different details';
  end if;
  return saved.id;
end;
$$;

revoke execute on function public.sbuild_add_project_pdf_remark(uuid,uuid,integer,numeric,numeric,text,numeric,numeric,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_add_project_pdf_remark(uuid,uuid,integer,numeric,numeric,text,numeric,numeric,uuid)
  to authenticated;

notify pgrst, 'reload schema';
commit;
