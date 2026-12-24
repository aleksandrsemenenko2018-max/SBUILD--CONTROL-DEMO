-- After the work-photo fixture, before applying the real communications/receipt/PDF migrations.
begin;
create table storage.buckets (id text primary key, name text not null, public boolean not null,
  file_size_limit bigint, allowed_mime_types text[]);
insert into storage.buckets (id,name,public) values
  ('sbuild-work-photos','sbuild-work-photos',false),
  ('sbuild-question-media','sbuild-question-media',false),
  ('sbuild-receipts','sbuild-receipts',false);
alter table storage.objects add foreign key (bucket_id) references storage.buckets(id);
-- The established photo fixture bootstrap policy must not grant access to unrelated buckets.
drop policy fixture_legacy_object_access on storage.objects;
create policy fixture_photo_base_access on storage.objects for all to authenticated
  using (bucket_id='sbuild-work-photos') with check (bucket_id='sbuild-work-photos');

create function storage.foldername(name text) returns text[] language sql immutable
as $$select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/'))-1]$$;
create function sbuild_private.is_owner() returns boolean language sql stable security definer set search_path = ''
as $$select exists (select 1 from public.sbuild_profiles
                    where user_id=(select auth.uid()) and role='owner' and active)$$;
grant select on public.sbuild_projects to authenticated;
create table public.sbuild_project_contacts (id uuid primary key, project_id uuid not null, role text not null);
create table public.sbuild_questions (id uuid primary key, project_id uuid not null,
  created_by uuid not null, recipient_contact_id uuid not null, recipient_role text not null, status text not null);
create table public.sbuild_question_messages (id uuid primary key, question_id uuid not null,
  author_user_id uuid, author_contact_id uuid, media_path text);
alter table public.sbuild_project_contacts enable row level security;
alter table public.sbuild_questions enable row level security;
alter table public.sbuild_question_messages enable row level security;
grant select,insert,update on public.sbuild_project_contacts,public.sbuild_questions,
  public.sbuild_question_messages to authenticated;
create table public.sbuild_expenses (id uuid primary key, project_id uuid not null,
  description text not null, amount numeric not null, receipt_path text, incurred_on date not null);
alter table public.sbuild_expenses enable row level security;
commit;
