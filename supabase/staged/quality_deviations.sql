-- Apply after linked quality checklist review.
begin;
create table public.sbuild_quality_deviations (
  id uuid primary key,
  checklist_id uuid not null references public.sbuild_quality_checklists(id),
  description text not null check (char_length(description) between 1 and 2000),
  proposed_by uuid not null references public.sbuild_profiles(user_id),
  proposed_at timestamptz not null default statement_timestamp(),
  unique(id,proposed_by)
);
create index quality_deviations_checklist_idx on public.sbuild_quality_deviations(checklist_id,proposed_at,id);
create table public.sbuild_quality_deviation_decisions (
  deviation_id uuid primary key,
  proposed_by uuid not null,
  reviewed_by uuid not null references public.sbuild_profiles(user_id),
  outcome text not null check (outcome in ('approved','returned')),
  reason text not null check (char_length(reason) between 1 and 1000),
  reviewed_at timestamptz not null default statement_timestamp(),
  check (proposed_by <> reviewed_by),
  foreign key (deviation_id,proposed_by) references public.sbuild_quality_deviations(id,proposed_by)
);
alter table public.sbuild_quality_deviations enable row level security;
alter table public.sbuild_quality_deviation_decisions enable row level security;
revoke all on public.sbuild_quality_deviations,public.sbuild_quality_deviation_decisions from public,anon,authenticated,service_role;
grant select on public.sbuild_quality_deviations,public.sbuild_quality_deviation_decisions to authenticated;
create policy quality_deviations_scoped_read on public.sbuild_quality_deviations for select to authenticated using (
  exists(select 1 from public.sbuild_quality_checklists c where c.id=checklist_id)
);
create policy quality_deviation_decisions_scoped_read on public.sbuild_quality_deviation_decisions for select to authenticated using (
  exists(select 1 from public.sbuild_quality_deviations d where d.id=deviation_id)
);
create view public.sbuild_quality_deviation_history with (security_invoker=true) as
select d.id,d.checklist_id,d.description,d.proposed_by,d.proposed_at,
  coalesce(r.outcome,'proposed') as status,r.reason,r.reviewed_by,r.reviewed_at
from public.sbuild_quality_deviations d left join public.sbuild_quality_deviation_decisions r on r.deviation_id=d.id;
revoke all on public.sbuild_quality_deviation_history from public,anon,authenticated,service_role;
grant select on public.sbuild_quality_deviation_history to authenticated;

create function public.sbuild_propose_quality_deviation(p_id uuid,p_checklist_id uuid,p_description text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  saved public.sbuild_quality_deviations%rowtype;
begin
  if actor is null or not exists (
    select 1 from public.sbuild_quality_checklists c where c.id=p_checklist_id and c.report_id is not null
    and sbuild_private.can_read_report_quality(c.project_id,c.report_id) is true
  ) then raise insufficient_privilege; end if;
  insert into public.sbuild_quality_deviations(id,checklist_id,description,proposed_by)
  values (p_id,p_checklist_id,btrim(p_description,E' \t\n\r'),actor) on conflict (id) do nothing;
  select * into strict saved from public.sbuild_quality_deviations where id=p_id;
  if (saved.checklist_id,saved.description,saved.proposed_by)
    is distinct from (p_checklist_id,btrim(p_description,E' \t\n\r'),actor) then
    raise unique_violation using message = 'Deviation ID reused with different details';
  end if;
  return p_id;
end;
$$;
create function public.sbuild_review_quality_deviation(p_id uuid,p_outcome text,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  author uuid;
  saved public.sbuild_quality_deviation_decisions%rowtype;
begin
  select d.proposed_by into author from public.sbuild_quality_deviations d
  join public.sbuild_quality_checklists c on c.id=d.checklist_id
  where d.id=p_id and sbuild_private.can_manage_project(c.project_id) is true
    and sbuild_private.can_access_project(c.project_id) is true
  for update of d;
  if actor is null or not found or actor=author then raise insufficient_privilege; end if;
  insert into public.sbuild_quality_deviation_decisions(deviation_id,proposed_by,reviewed_by,outcome,reason)
  values (p_id,author,actor,p_outcome,btrim(p_reason,E' \t\n\r')) on conflict (deviation_id) do nothing;
  select * into strict saved from public.sbuild_quality_deviation_decisions where deviation_id=p_id;
  if (saved.reviewed_by,saved.outcome,saved.reason) is distinct from (actor,p_outcome,btrim(p_reason,E' \t\n\r')) then
    raise unique_violation using message = 'This deviation already has a decision';
  end if;
  return p_id;
end;
$$;
revoke execute on function public.sbuild_propose_quality_deviation(uuid,uuid,text),
 public.sbuild_review_quality_deviation(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_propose_quality_deviation(uuid,uuid,text),
 public.sbuild_review_quality_deviation(uuid,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
