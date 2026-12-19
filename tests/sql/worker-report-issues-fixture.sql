-- Add the columns already present on canonical staging; no grants added.
alter table public.sbuild_issues
 add column if not exists title text not null default '',
 add column if not exists reported_by uuid,
 add column if not exists resolution text not null default '',
 add column if not exists created_at timestamptz not null default now(),
 add column if not exists updated_at timestamptz not null default now();
