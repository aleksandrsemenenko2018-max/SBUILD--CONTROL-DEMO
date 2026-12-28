alter role authenticator login;
alter table public.sbuild_projects add column name text,add column address text,add column status text,add column created_at timestamptz;
grant authenticated,anon to authenticator;
create or replace function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create function sbuild_private.can_manage_project(uuid) returns boolean language sql stable as $$select sbuild_private.is_owner()$$;
create table public.sbuild_zones(id uuid primary key, project_id uuid,name text,parent_id uuid);
create table public.sbuild_work_reports(id uuid primary key,project_id uuid,zone_id uuid,worker_id uuid,status text);
create table public.sbuild_issues(id uuid primary key, project_id uuid, assigned_to uuid,reported_by uuid,title text,status text default 'open',resolution text,created_at timestamptz default now(),updated_at timestamptz);
create table public.sbuild_questions(id uuid primary key, project_id uuid,created_by uuid,status text);
create table public.sbuild_question_messages(id uuid primary key,question_id uuid references public.sbuild_questions,media_path text);
create table storage.buckets(id text primary key,public boolean);
insert into storage.buckets values ('sbuild-project-pdfs',false),('sbuild-work-photos',false),('sbuild-question-media',false),('sbuild-receipts',false);
create policy media on storage.objects for all to authenticated using(bucket_id='sbuild-question-media');
do $$
declare t text;
begin
 foreach t in array array['sbuild_zones','sbuild_work_reports','sbuild_issues','sbuild_questions','sbuild_question_messages'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('grant select on public.%I to authenticated',t);
 if t<>'sbuild_issues' then
 execute format('create policy baseline on public.%I for select to authenticated using (true)',t);
 end if;
 end loop;
end $$;
