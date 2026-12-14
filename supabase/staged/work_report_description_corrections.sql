-- A clerical addendum leaves the approved report and any publication untouched.
begin;
create table public.sbuild_work_report_description_corrections (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  report_id uuid not null references public.sbuild_work_reports(id),
  original_description text not null,
  replacement_description text not null check (char_length(replacement_description) between 1 and 2000),
  reason text not null check (char_length(reason) between 1 and 1000),
  proposed_by uuid not null references public.sbuild_profiles(user_id),
  proposed_at timestamptz not null default statement_timestamp(),
  unique(id,proposed_by)
);
create index work_report_description_corrections_source_idx
  on public.sbuild_work_report_description_corrections(project_id,report_id,proposed_at);
create table public.sbuild_work_report_description_reviews (
  correction_id uuid primary key,
  proposed_by uuid not null,
  reviewed_by uuid not null references public.sbuild_profiles(user_id),
  outcome text not null check (outcome in ('accepted','returned')),
  reason text not null check (char_length(reason) between 1 and 1000),
  reviewed_at timestamptz not null default statement_timestamp(),
  check (proposed_by<>reviewed_by),
  foreign key(correction_id,proposed_by) references public.sbuild_work_report_description_corrections(id,proposed_by)
);
alter table public.sbuild_work_report_description_corrections enable row level security;
alter table public.sbuild_work_report_description_reviews enable row level security;
revoke all on public.sbuild_work_report_description_corrections,public.sbuild_work_report_description_reviews
  from public,anon,authenticated,service_role;
grant select on public.sbuild_work_report_description_corrections,public.sbuild_work_report_description_reviews to authenticated;
create policy work_report_description_corrections_read on public.sbuild_work_report_description_corrections
  for select to authenticated using (
    sbuild_private.can_access_project(project_id) and
    (proposed_by=(select auth.uid()) or (select sbuild_private.is_owner()))
  );
create policy work_report_description_reviews_read on public.sbuild_work_report_description_reviews
  for select to authenticated using (
    exists(select 1 from public.sbuild_work_report_description_corrections c where c.id=correction_id)
  );
create view public.sbuild_work_report_description_correction_history with (security_invoker=true) as
select c.id,c.project_id,c.report_id,c.original_description,c.replacement_description,c.reason,c.proposed_by,c.proposed_at,
  coalesce(r.outcome,'proposed') as status,r.reason as review_reason,r.reviewed_by,r.reviewed_at
from public.sbuild_work_report_description_corrections c
left join public.sbuild_work_report_description_reviews r on r.correction_id=c.id;
revoke all on public.sbuild_work_report_description_correction_history from public,anon,authenticated,service_role;
grant select on public.sbuild_work_report_description_correction_history to authenticated;

create function public.sbuild_propose_work_report_description_correction(
 p_id uuid,p_report_id uuid,p_replacement_description text,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 source public.sbuild_work_reports%rowtype;
 saved public.sbuild_work_report_description_corrections%rowtype;
 replacement text := btrim(p_replacement_description,E' \r\n\t');
 note text := btrim(p_reason,E' \r\n\t');
begin
 select * into source from public.sbuild_work_reports r where r.id=p_report_id and r.worker_id=actor
   and sbuild_private.can_access_project(r.project_id) is true for share;
 if actor is null or not found then raise insufficient_privilege; end if;
 if source.status is distinct from 'owner_approved' or replacement is not distinct from source.description then
   raise check_violation using message='Select an approved report and a corrected description';
 end if;
 insert into public.sbuild_work_report_description_corrections
   (id,project_id,report_id,original_description,replacement_description,reason,proposed_by)
 values(p_id,source.project_id,p_report_id,source.description,replacement,note,actor) on conflict(id) do nothing;
 select * into strict saved from public.sbuild_work_report_description_corrections where id=p_id;
 if (saved.report_id,saved.replacement_description,saved.reason,saved.proposed_by)
    is distinct from (p_report_id,replacement,note,actor) then raise unique_violation; end if;
 return p_id;
end;
$$;

create function public.sbuild_review_work_report_description_correction(p_id uuid,p_outcome text,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 proposal public.sbuild_work_report_description_corrections%rowtype;
 saved public.sbuild_work_report_description_reviews%rowtype;
 note text := btrim(p_reason,E' \r\n\t');
begin
 if actor is null or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
 select * into proposal from public.sbuild_work_report_description_corrections c
 where c.id=p_id and c.proposed_by<>actor and sbuild_private.can_access_project(c.project_id) is true for update;
 if not found then raise insufficient_privilege; end if;
 insert into public.sbuild_work_report_description_reviews(correction_id,proposed_by,reviewed_by,outcome,reason)
 values (p_id,proposal.proposed_by,actor,p_outcome,note) on conflict(correction_id) do nothing;
 select * into strict saved from public.sbuild_work_report_description_reviews where correction_id=p_id;
 if (saved.reviewed_by,saved.outcome,saved.reason) is distinct from (actor,p_outcome,note) then raise unique_violation; end if;
 return p_id;
end;
$$;
revoke execute on function public.sbuild_propose_work_report_description_correction(uuid,uuid,text,text),
 public.sbuild_review_work_report_description_correction(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_propose_work_report_description_correction(uuid,uuid,text,text),
 public.sbuild_review_work_report_description_correction(uuid,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
