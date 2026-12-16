-- Disposable work-estimate fixture; no hosted schema changes.
create table if not exists public.sbuild_issues(
 id uuid primary key,project_id uuid not null,zone_id uuid,title text not null,description text not null,
 category text not null,priority text not null,status text not null,reported_by uuid not null
);
