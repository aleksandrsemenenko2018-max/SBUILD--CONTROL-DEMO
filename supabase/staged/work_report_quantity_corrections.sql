-- A reviewed volume addendum leaves the approved report and any publication untouched.
begin;
create table public.sbuild_work_report_quantity_corrections (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  report_id uuid not null references public.sbuild_work_reports(id),
  original_quantity numeric(14,3) not null,
  source_unit text not null,
  replacement_quantity numeric(14,3) not null check (replacement_quantity between 0 and 99999999999.999),
  reason text not null check (char_length(reason) between 1 and 1000),
  proposed_by uuid not null references public.sbuild_profiles(user_id),
  proposed_at timestamptz not null default statement_timestamp(),
  unique(id,proposed_by)
);
create index work_report_quantity_corrections_source_idx
  on public.sbuild_work_report_quantity_corrections(project_id,report_id,proposed_at);
create table public.sbuild_work_report_quantity_reviews (
  correction_id uuid primary key,
  proposed_by uuid not null,
  reviewed_by uuid not null references public.sbuild_profiles(user_id),
  outcome text not null check (outcome in ('accepted','returned')),
  reason text not null check (char_length(reason) between 1 and 1000),
  reviewed_at timestamptz not null default statement_timestamp(),
  check (proposed_by<>reviewed_by),
  foreign key(correction_id,proposed_by) references public.sbuild_work_report_quantity_corrections(id,proposed_by)
);
alter table public.sbuild_work_report_quantity_corrections enable row level security;
alter table public.sbuild_work_report_quantity_reviews enable row level security;
revoke all on public.sbuild_work_report_quantity_corrections,public.sbuild_work_report_quantity_reviews
  from public,anon,authenticated,service_role;
grant select on public.sbuild_work_report_quantity_corrections,public.sbuild_work_report_quantity_reviews to authenticated;
create policy work_report_quantity_corrections_read on public.sbuild_work_report_quantity_corrections
  for select to authenticated using (
    sbuild_private.can_access_project(project_id) and
    (proposed_by=(select auth.uid()) or (select sbuild_private.is_owner()))
  );
create policy work_report_quantity_reviews_read on public.sbuild_work_report_quantity_reviews
  for select to authenticated using (
    exists(select 1 from public.sbuild_work_report_quantity_corrections c where c.id=correction_id)
  );
create view public.sbuild_work_report_quantity_correction_history with (security_invoker=true) as
select c.id,c.project_id,c.report_id,c.original_quantity,c.replacement_quantity,c.source_unit,c.reason,c.proposed_by,c.proposed_at,
  coalesce(r.outcome,'proposed') as status,r.reason as review_reason,r.reviewed_by,r.reviewed_at
from public.sbuild_work_report_quantity_corrections c
left join public.sbuild_work_report_quantity_reviews r on r.correction_id=c.id;
revoke all on public.sbuild_work_report_quantity_correction_history from public,anon,authenticated,service_role;
grant select on public.sbuild_work_report_quantity_correction_history to authenticated;

create function public.sbuild_propose_work_report_quantity_correction(
 p_id uuid,p_report_id uuid,p_replacement_quantity numeric,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 source public.sbuild_work_reports%rowtype;
 saved public.sbuild_work_report_quantity_corrections%rowtype;
 replacement numeric := p_replacement_quantity;
 note text := btrim(p_reason,E' \r\n\t');
begin
 select * into source from public.sbuild_work_reports r where r.id=p_report_id and r.worker_id=actor
   and sbuild_private.can_access_project(r.project_id) is true for share;
 if actor is null or not found then raise insufficient_privilege; end if;
 if source.status is distinct from 'owner_approved' or replacement is null or
    replacement not between 0 and 99999999999.999 or trunc(replacement,3) is distinct from replacement or
    replacement is not distinct from source.quantity then
   raise check_violation using message='Select an approved report and a different nonnegative volume with at most three decimals';
 end if;
 insert into public.sbuild_work_report_quantity_corrections
   (id,project_id,report_id,original_quantity,replacement_quantity,source_unit,reason,proposed_by)
 values(p_id,source.project_id,p_report_id,source.quantity,replacement,source.unit,note,actor) on conflict(id) do nothing;
 select * into strict saved from public.sbuild_work_report_quantity_corrections where id=p_id;
 if (saved.report_id,saved.replacement_quantity,saved.reason,saved.proposed_by)
    is distinct from (p_report_id,replacement,note,actor) then raise unique_violation; end if;
 return p_id;
end;
$$;

create function public.sbuild_review_work_report_quantity_correction(p_id uuid,p_outcome text,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 proposal public.sbuild_work_report_quantity_corrections%rowtype;
 saved public.sbuild_work_report_quantity_reviews%rowtype;
 note text := btrim(p_reason,E' \r\n\t');
begin
 if actor is null or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
 select * into proposal from public.sbuild_work_report_quantity_corrections c
 where c.id=p_id and c.proposed_by<>actor and sbuild_private.can_access_project(c.project_id) is true for update;
 if not found then raise insufficient_privilege; end if;
 insert into public.sbuild_work_report_quantity_reviews(correction_id,proposed_by,reviewed_by,outcome,reason)
 values (p_id,proposal.proposed_by,actor,p_outcome,note) on conflict(correction_id) do nothing;
 select * into strict saved from public.sbuild_work_report_quantity_reviews where correction_id=p_id;
 if (saved.reviewed_by,saved.outcome,saved.reason) is distinct from (actor,p_outcome,note) then raise unique_violation; end if;
 return p_id;
end;
$$;
revoke execute on function public.sbuild_propose_work_report_quantity_correction(uuid,uuid,numeric,text),
 public.sbuild_review_work_report_quantity_correction(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_propose_work_report_quantity_correction(uuid,uuid,numeric,text),
 public.sbuild_review_work_report_quantity_correction(uuid,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
