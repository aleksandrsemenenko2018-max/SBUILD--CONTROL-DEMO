begin;

-- The PDF payload remains in private Storage; project members read only registered PDFs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sbuild-project-pdfs', 'sbuild-project-pdfs', false, 15728640, array['application/pdf']);

create table public.sbuild_project_pdfs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.sbuild_projects(id),
  room_id uuid references public.sbuild_zones(id),
  storage_path text not null unique,
  title text not null check (char_length(title) between 1 and 200 and title !~ '[[:cntrl:]]'),
  uploaded_by uuid not null references public.sbuild_profiles(user_id),
  file_size integer not null check (file_size between 5 and 15728640),
  created_at timestamptz not null default statement_timestamp()
);
create index sbuild_project_pdfs_scope_idx on public.sbuild_project_pdfs(project_id, room_id, created_at);
alter table public.sbuild_project_pdfs enable row level security;
revoke all on table public.sbuild_project_pdfs from public, anon, authenticated;
grant select on table public.sbuild_project_pdfs to authenticated;
create function sbuild_private.can_view_project_pdfs(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select sbuild_private.can_access_project(pid) is true and exists (
    select 1 from public.sbuild_profiles profile
    where profile.user_id = (select auth.uid()) and profile.active
      and profile.role in ('owner','technical_director','commercial_director','foreman','brigadier','worker','accountant')
  )
$$;
revoke execute on function sbuild_private.can_view_project_pdfs(uuid) from public, anon;
grant execute on function sbuild_private.can_view_project_pdfs(uuid) to authenticated;
create policy project_pdf_catalog_read on public.sbuild_project_pdfs for select to authenticated
  using (sbuild_private.can_view_project_pdfs(project_id));

create function sbuild_private.can_upload_project_pdf(object_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  with scope as (
    select regexp_match(object_path,
      '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/(project|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    ) as parts
  )
  select exists (
    select 1 from scope join public.sbuild_projects project on project.id = parts[1]::uuid
    where sbuild_private.is_owner() and sbuild_private.can_manage_project(project.id)
      and (parts[2] = 'project' or exists (
        select 1 from public.sbuild_zones room
        where room.id = nullif(parts[2], 'project')::uuid and room.project_id = project.id and room.kind = 'room'
      ))
  )
$$;

create function sbuild_private.can_read_project_pdf(object_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sbuild_project_pdfs document
    where document.storage_path = object_path and sbuild_private.can_view_project_pdfs(document.project_id)
  ) or (
    sbuild_private.can_upload_project_pdf(object_path) and exists (
      select 1 from storage.objects object
      where object.bucket_id = 'sbuild-project-pdfs' and object.name = object_path
        and coalesce(object.owner_id, object.owner::text) = (select auth.uid())::text
    )
  )
$$;
revoke execute on function sbuild_private.can_upload_project_pdf(text),
  sbuild_private.can_read_project_pdf(text) from public, anon;
grant execute on function sbuild_private.can_upload_project_pdf(text),
  sbuild_private.can_read_project_pdf(text) to authenticated;

create policy project_pdf_object_read on storage.objects for select to authenticated
  using (bucket_id = 'sbuild-project-pdfs' and sbuild_private.can_read_project_pdf(name));
create policy project_pdf_object_read_guard on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'sbuild-project-pdfs' or sbuild_private.can_read_project_pdf(name));
create policy project_pdf_object_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'sbuild-project-pdfs'
    and coalesce(owner_id, owner::text) = (select auth.uid())::text
    and sbuild_private.can_upload_project_pdf(name));
create policy project_pdf_object_insert_guard on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'sbuild-project-pdfs' or (
    coalesce(owner_id, owner::text) = (select auth.uid())::text
    and sbuild_private.can_upload_project_pdf(name)
  ));
create policy project_pdf_object_no_update on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'sbuild-project-pdfs') with check (bucket_id <> 'sbuild-project-pdfs');
create policy project_pdf_object_no_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'sbuild-project-pdfs');
create policy project_pdf_object_no_anon on storage.objects as restrictive for all to anon
  using (bucket_id <> 'sbuild-project-pdfs') with check (bucket_id <> 'sbuild-project-pdfs');

create function sbuild_private.register_project_pdf(pid uuid, rid uuid, object_path text, document_title text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  normalized_title text := btrim(document_title);
  file_size integer;
  mime text;
  document_id uuid;
begin
  if actor is null or not coalesce(sbuild_private.is_owner(), false)
      or not coalesce(sbuild_private.can_manage_project(pid), false) then
    raise insufficient_privilege using message = 'Only an authorized owner can register a project PDF';
  end if;
  if pid is null or object_path is null
      or object_path !~ ('^' || pid::text || '/' || coalesce(rid::text, 'project') || '/')
      or not sbuild_private.can_upload_project_pdf(object_path) then
    raise check_violation using message = 'The PDF path must match an existing project and its selected room';
  end if;
  if normalized_title is null or char_length(normalized_title) not between 1 and 200
      or normalized_title ~ '[[:cntrl:]]' then
    raise check_violation using message = 'Enter a project PDF title between 1 and 200 characters';
  end if;

  select object.metadata->>'mimetype', case when object.metadata->>'size' ~ '^[0-9]{1,8}$'
    then (object.metadata->>'size')::integer end into mime, file_size
  from storage.objects object
  where object.bucket_id = 'sbuild-project-pdfs' and object.name = object_path
    and coalesce(object.owner_id, object.owner::text) = actor::text
  for share;
  if not found or mime is distinct from 'application/pdf' or file_size is null
      or file_size not between 5 and 15728640 then
    raise check_violation using message = 'An owned PDF object from 1 byte to 15 MiB is required';
  end if;

  insert into public.sbuild_project_pdfs (
    project_id, room_id, storage_path, title, uploaded_by, file_size
  ) values (pid, rid, object_path, normalized_title, actor, file_size)
  on conflict (storage_path) do nothing returning id into document_id;
  if document_id is not null then return document_id; end if;

  select document.id into document_id from public.sbuild_project_pdfs document
  where document.storage_path = object_path and document.project_id = pid
    and document.room_id is not distinct from rid and document.uploaded_by = actor
    and document.title = normalized_title;
  if not found then
    raise unique_violation using message = 'The PDF object is already registered with different details';
  end if;
  return document_id;
end
$$;

create function public.sbuild_register_project_pdf(
  p_project_id uuid, p_room_id uuid, p_storage_path text, p_title text
)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.register_project_pdf(p_project_id,p_room_id,p_storage_path,p_title)
$$;
revoke execute on function sbuild_private.register_project_pdf(uuid,uuid,text,text),
  public.sbuild_register_project_pdf(uuid,uuid,text,text) from public, anon;
grant execute on function sbuild_private.register_project_pdf(uuid,uuid,text,text),
  public.sbuild_register_project_pdf(uuid,uuid,text,text) to authenticated;

commit;
