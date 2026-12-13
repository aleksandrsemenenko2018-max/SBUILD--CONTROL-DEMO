-- Requires the staged work-assignment roster and work_instruction_acknowledgement.sql.
begin;

create table public.sbuild_open_job_listings (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  zone_id uuid not null references public.sbuild_zones(id),
  title text not null check (char_length(title) between 1 and 150),
  instruction_text text not null check (char_length(btrim(instruction_text)) between 1 and 4000),
  due_on date check (due_on is null or isfinite(due_on)),
  published_by uuid not null references public.sbuild_profiles(user_id),
  published_at timestamptz not null default statement_timestamp(),
  selected_worker_id uuid,
  assignment_id uuid unique references public.sbuild_work_assignments(id),
  awarded_at timestamptz,
  check ((assignment_id is null and selected_worker_id is null and awarded_at is null)
    or (assignment_id is not null and selected_worker_id is not null and awarded_at is not null))
);

create table public.sbuild_open_job_interests (
  listing_id uuid not null references public.sbuild_open_job_listings(id),
  worker_id uuid not null references public.sbuild_profiles(user_id),
  expressed_at timestamptz not null default statement_timestamp(),
  primary key (listing_id, worker_id)
);
alter table public.sbuild_open_job_listings add foreign key (id, selected_worker_id)
  references public.sbuild_open_job_interests(listing_id, worker_id);
create index open_job_listings_project_idx on public.sbuild_open_job_listings(project_id, published_at desc, id);

alter table public.sbuild_open_job_listings enable row level security;
alter table public.sbuild_open_job_interests enable row level security;
revoke all on public.sbuild_open_job_listings, public.sbuild_open_job_interests from public, anon, authenticated, service_role;
grant select on public.sbuild_open_job_listings, public.sbuild_open_job_interests to authenticated;

create function sbuild_private.can_express_open_job_interest(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select sbuild_private.can_access_project(p_project_id) is true and exists (
    select 1 from public.sbuild_profiles profile
    join public.sbuild_project_members member on member.user_id = profile.user_id
    where profile.user_id = (select auth.uid()) and profile.active and profile.role in ('worker', 'brigadier')
      and member.project_id = p_project_id
  )
$$;
revoke execute on function sbuild_private.can_express_open_job_interest(uuid) from public, anon, authenticated, service_role;
grant execute on function sbuild_private.can_express_open_job_interest(uuid) to authenticated;

create policy open_job_listings_read on public.sbuild_open_job_listings for select to authenticated using (
  sbuild_private.can_manage_project(project_id) or (
    sbuild_private.can_express_open_job_interest(project_id) and
    (assignment_id is null or selected_worker_id = (select auth.uid()))
  )
);
create policy open_job_interests_read on public.sbuild_open_job_interests for select to authenticated using (
  exists (
    select 1 from public.sbuild_open_job_listings listing where listing.id = listing_id and
      (sbuild_private.can_manage_project(listing.project_id) or worker_id = (select auth.uid()))
  )
);

create function public.sbuild_publish_open_job(
  p_listing_id uuid, p_project_id uuid, p_zone_id uuid, p_title text, p_instruction_text text, p_due_on date default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  clean_title text := btrim(p_title);
  instructions text := btrim(p_instruction_text);
  listing public.sbuild_open_job_listings%rowtype;
begin
  if actor is null or sbuild_private.can_manage_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project manager may publish open work';
  end if;
  if p_listing_id is null or clean_title is null or char_length(clean_title) not between 1 and 150
    or instructions is null or char_length(instructions) not between 1 and 4000
    or p_due_on is not null and not isfinite(p_due_on) then
    raise invalid_parameter_value using message = 'Provide a valid listing ID, title, work instructions and optional due date';
  end if;
  if not exists (select 1 from public.sbuild_zones zone where zone.id = p_zone_id and zone.project_id = p_project_id) then
    raise check_violation using message = 'The work zone must belong to the project';
  end if;
  insert into public.sbuild_open_job_listings(id, project_id, zone_id, title, instruction_text, due_on, published_by)
  values (p_listing_id, p_project_id, p_zone_id, clean_title, instructions, p_due_on, actor) on conflict (id) do nothing;
  select * into strict listing from public.sbuild_open_job_listings where id = p_listing_id;
  if (listing.project_id, listing.zone_id, listing.title, listing.instruction_text, listing.due_on, listing.published_by)
    is distinct from (p_project_id, p_zone_id, clean_title, instructions, p_due_on, actor) then
    raise unique_violation using message = 'This open job ID is already used for another listing';
  end if;
  return listing.id;
end;
$$;

create function public.sbuild_express_open_job_interest(p_listing_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  listing public.sbuild_open_job_listings%rowtype;
begin
  select * into listing from public.sbuild_open_job_listings
    where id = p_listing_id and sbuild_private.can_express_open_job_interest(project_id) for update;
  if actor is null or not found then
    raise insufficient_privilege using message = 'Only an eligible project worker may respond to this listing';
  end if;
  if exists (select 1 from public.sbuild_open_job_interests where listing_id = listing.id and worker_id = actor) then
    return listing.id;
  end if;
  if listing.assignment_id is not null then
    raise check_violation using message = 'This listing has already been awarded';
  end if;
  insert into public.sbuild_open_job_interests(listing_id, worker_id) values (listing.id, actor);
  return listing.id;
end;
$$;

create function public.sbuild_award_open_job(p_listing_id uuid, p_worker_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  listing public.sbuild_open_job_listings%rowtype;
  assignment uuid;
begin
  select * into listing from public.sbuild_open_job_listings
    where id = p_listing_id and sbuild_private.can_manage_project(project_id) for update;
  if actor is null or not found then
    raise insufficient_privilege using message = 'Only a project manager may award this listing';
  end if;
  if listing.assignment_id is not null then
    if listing.selected_worker_id = p_worker_id then return listing.assignment_id; end if;
    raise check_violation using message = 'This listing has already been awarded to another worker';
  end if;
  if not exists (select 1 from public.sbuild_open_job_interests
    where listing_id = listing.id and worker_id = p_worker_id) then
    raise check_violation using message = 'Select a worker who responded to this listing';
  end if;
  if not exists (select 1 from sbuild_private.work_assignment_roster(listing.project_id) roster
    join public.sbuild_profiles profile on profile.user_id = roster.user_id
    where roster.user_id = p_worker_id and profile.role in ('worker', 'brigadier')) then
    raise check_violation using message = 'Select an eligible active project worker';
  end if;
  insert into public.sbuild_work_assignments(project_id, zone_id, assigned_to, title, instruction_text, due_on)
  values (listing.project_id, listing.zone_id, p_worker_id, listing.title, listing.instruction_text, listing.due_on)
  returning id into assignment;
  update public.sbuild_open_job_listings
    set assignment_id = assignment, selected_worker_id = p_worker_id, awarded_at = statement_timestamp()
    where id = listing.id;
  return assignment;
end;
$$;

revoke execute on function public.sbuild_publish_open_job(uuid, uuid, uuid, text, text, date),
  public.sbuild_express_open_job_interest(uuid), public.sbuild_award_open_job(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_publish_open_job(uuid, uuid, uuid, text, text, date),
  public.sbuild_express_open_job_interest(uuid), public.sbuild_award_open_job(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
