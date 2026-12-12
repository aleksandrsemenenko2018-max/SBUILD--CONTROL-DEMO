-- Apply after S-BUILD projects and the private project-manager authorization helper.
begin;

create table public.sbuild_estimate_review_drafts (
  project_id uuid not null references public.sbuild_projects(id),
  revision integer not null check (revision > 0),
  request_id uuid not null unique,
  actor_id uuid not null,
  rows jsonb not null,
  updated_at timestamptz not null default statement_timestamp(),
  primary key (project_id, revision)
);

alter table public.sbuild_estimate_review_drafts enable row level security;
revoke all on public.sbuild_estimate_review_drafts from public, anon, authenticated;
grant select (project_id, revision, rows, updated_at)
  on public.sbuild_estimate_review_drafts to authenticated;

create policy estimate_review_drafts_read on public.sbuild_estimate_review_drafts
  for select to authenticated using (sbuild_private.can_manage_project(project_id));

create function sbuild_private.save_estimate_review_draft(
  p_project_id uuid, p_expected_revision integer, p_request_id uuid, p_rows jsonb
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  saved public.sbuild_estimate_review_drafts%rowtype;
  current_revision integer;
  draft_row jsonb;
  page_number numeric;
  row_keys constant text[] := array['label', 'unit', 'quantity', 'kind', 'page', 'source'];
begin
  if actor is null or p_project_id is null
     or sbuild_private.can_manage_project(p_project_id) is not true then
    raise exception 'estimate_review_draft_forbidden' using errcode = '42501';
  end if;
  if p_expected_revision is null or p_expected_revision < 0 or p_request_id is null
     or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'estimate_review_draft_invalid' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 1000 or octet_length(p_rows::text) > 524288 then
    raise exception 'estimate_review_draft_invalid' using errcode = '22023';
  end if;

  for draft_row in select value from jsonb_array_elements(p_rows)
  loop
    if jsonb_typeof(draft_row) is distinct from 'object' then
      raise exception 'estimate_review_draft_invalid_row' using errcode = '22023';
    end if;
    if not (draft_row ?& row_keys) or draft_row - row_keys <> '{}'::jsonb
       or jsonb_typeof(draft_row->'label') <> 'string'
       or jsonb_typeof(draft_row->'unit') <> 'string'
       or jsonb_typeof(draft_row->'kind') <> 'string'
       or jsonb_typeof(draft_row->'source') <> 'string'
       or jsonb_typeof(draft_row->'quantity') <> 'number'
       or jsonb_typeof(draft_row->'page') not in ('number', 'null') then
      raise exception 'estimate_review_draft_invalid_row' using errcode = '22023';
    end if;
    if char_length(btrim(draft_row->>'label')) not between 1 and 240
       or char_length(btrim(draft_row->>'unit')) not between 1 and 32
       or char_length(draft_row->>'label') > 240
       or char_length(draft_row->>'unit') > 32
       or char_length(draft_row->>'source') > 400
       or draft_row->>'kind' not in ('work', 'material')
       or (draft_row->>'quantity')::numeric <= 0
       or (draft_row->>'quantity')::numeric > 1000000000000 then
      raise exception 'estimate_review_draft_invalid_row' using errcode = '22023';
    end if;
    if jsonb_typeof(draft_row->'page') = 'number' then
      page_number := (draft_row->>'page')::numeric;
      if page_number not between 1 and 2147483647 or page_number <> trunc(page_number) then
        raise exception 'estimate_review_draft_invalid_row' using errcode = '22023';
      end if;
    end if;
  end loop;

  -- Serialize saves per project, including the compare-and-swap for a missing revision.
  perform pg_advisory_xact_lock(hashtextextended('sbuild-estimate-review-draft:' || p_project_id::text, 0));

  if sbuild_private.can_manage_project(p_project_id) is not true then
    raise exception 'estimate_review_draft_forbidden' using errcode = '42501';
  end if;

  select * into saved from public.sbuild_estimate_review_drafts where request_id = p_request_id;
  if found then
    if saved.project_id = p_project_id and saved.actor_id = actor
       and saved.revision - 1 = p_expected_revision and saved.rows = p_rows then
      return saved.revision;
    end if;
    raise exception 'estimate_review_draft_request_conflict' using errcode = '23505';
  end if;

  select coalesce(max(revision), 0) into current_revision
    from public.sbuild_estimate_review_drafts where project_id = p_project_id;
  if current_revision <> p_expected_revision then
    raise exception 'estimate_review_draft_revision_conflict' using errcode = '40001';
  end if;

  insert into public.sbuild_estimate_review_drafts (project_id, revision, request_id, actor_id, rows)
    values (p_project_id, current_revision + 1, p_request_id, actor, p_rows)
    on conflict (request_id) do nothing;
  if not found then
    -- A concurrent request for another project used this ID after the initial lookup.
    raise exception 'estimate_review_draft_request_conflict' using errcode = '23505';
  end if;
  return current_revision + 1;
end;
$$;

create function public.sbuild_save_estimate_review_draft(
  p_project_id uuid, p_expected_revision integer, p_request_id uuid, p_rows jsonb
)
returns integer language sql security invoker set search_path = '' as $$
  select sbuild_private.save_estimate_review_draft(p_project_id, p_expected_revision, p_request_id, p_rows);
$$;

revoke execute on function sbuild_private.save_estimate_review_draft(uuid, integer, uuid, jsonb) from public, anon;
revoke execute on function public.sbuild_save_estimate_review_draft(uuid, integer, uuid, jsonb) from public, anon;
grant execute on function sbuild_private.save_estimate_review_draft(uuid, integer, uuid, jsonb) to authenticated;
grant execute on function public.sbuild_save_estimate_review_draft(uuid, integer, uuid, jsonb) to authenticated;

commit;
