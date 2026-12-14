-- Prospective additional work. Approval creates no report, assignment, estimate line or payment.
begin;
create table public.sbuild_additional_work_proposals (
 id uuid primary key,
 project_id uuid not null references public.sbuild_projects(id),
 zone_id uuid not null references public.sbuild_zones(id),
 description text not null check(char_length(description) between 1 and 500),
 unit text not null check(char_length(unit) between 1 and 30),
 quantity numeric not null check(quantity > 0 and quantity <= 1000000000),
 worker_rate_minor bigint check(worker_rate_minor between 0 and 100000000000000),
 currency text check(currency in ('UAH','USD','EUR','PLN')),
 proposed_by uuid not null references public.sbuild_profiles(user_id),
 proposed_at timestamptz not null default statement_timestamp(),
 unique(id,proposed_by),
 check((worker_rate_minor is null)=(currency is null))
);
create index additional_work_proposals_scope_idx on public.sbuild_additional_work_proposals(project_id,proposed_at,id);
create table public.sbuild_additional_work_decisions (
 proposal_id uuid primary key,proposed_by uuid not null,
 reviewed_by uuid not null references public.sbuild_profiles(user_id),
 outcome text not null check(outcome in ('accepted','returned')),
 reason text not null check(char_length(reason) between 1 and 1000),
 reviewed_at timestamptz not null default statement_timestamp(),
 check(proposed_by<>reviewed_by),
 foreign key(proposal_id,proposed_by) references public.sbuild_additional_work_proposals(id,proposed_by)
);
alter table public.sbuild_additional_work_proposals enable row level security;
alter table public.sbuild_additional_work_decisions enable row level security;
revoke all on public.sbuild_additional_work_proposals,public.sbuild_additional_work_decisions from public,anon,authenticated,service_role;
grant select on public.sbuild_additional_work_proposals,public.sbuild_additional_work_decisions to authenticated;
create policy additional_work_private_read on public.sbuild_additional_work_proposals for select to authenticated using (
 sbuild_private.can_access_project(project_id) and (proposed_by=(select auth.uid()) or (select sbuild_private.is_owner()))
);
create policy additional_work_decision_private_read on public.sbuild_additional_work_decisions for select to authenticated using (
 exists(select 1 from public.sbuild_additional_work_proposals p where p.id=proposal_id)
);
create view public.sbuild_additional_work_history with(security_invoker=true) as
select p.*,coalesce(d.outcome,'proposed') as status,d.reason,d.reviewed_by,d.reviewed_at
from public.sbuild_additional_work_proposals p left join public.sbuild_additional_work_decisions d on d.proposal_id=p.id;
revoke all on public.sbuild_additional_work_history from public,anon,authenticated,service_role;
grant select on public.sbuild_additional_work_history to authenticated;

create function public.sbuild_propose_additional_work(
 p_id uuid,p_project_id uuid,p_zone_id uuid,p_description text,p_unit text,p_quantity numeric,
 p_worker_rate_minor bigint default null,p_currency text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 saved public.sbuild_additional_work_proposals%rowtype;
 description_value text := btrim(p_description,E' \t\n\r');
 unit_value text := btrim(p_unit,E' \t\n\r');
begin
 if actor is null or sbuild_private.can_access_project(p_project_id) is distinct from true or not exists (
   select 1 from public.sbuild_profiles p join public.sbuild_project_members m on m.user_id=p.user_id
   where p.user_id=actor and p.active and p.role in ('worker','brigadier') and m.project_id=p_project_id
 ) then raise insufficient_privilege; end if;
 perform 1 from public.sbuild_zones z where z.id=p_zone_id and z.project_id=p_project_id for share;
 if not found then raise check_violation using message='Choose a zone from the selected project'; end if;
 insert into public.sbuild_additional_work_proposals
  (id,project_id,zone_id,description,unit,quantity,worker_rate_minor,currency,proposed_by)
 values(p_id,p_project_id,p_zone_id,description_value,unit_value,p_quantity,p_worker_rate_minor,p_currency,actor)
 on conflict(id) do nothing;
 select * into strict saved from public.sbuild_additional_work_proposals where id=p_id;
 if (saved.project_id,saved.zone_id,saved.description,saved.unit,saved.quantity,saved.worker_rate_minor,saved.currency,saved.proposed_by)
    is distinct from (p_project_id,p_zone_id,description_value,unit_value,p_quantity,p_worker_rate_minor,p_currency,actor) then
   raise unique_violation;
 end if;
 return p_id;
end;
$$;

create function public.sbuild_review_additional_work(p_id uuid,p_outcome text,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 author uuid;
 saved public.sbuild_additional_work_decisions%rowtype;
 note text := btrim(p_reason,E' \t\n\r');
begin
 if actor is null or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
 select p.proposed_by into author from public.sbuild_additional_work_proposals p
 where p.id=p_id and p.proposed_by<>actor and sbuild_private.can_access_project(p.project_id) is true for update;
 if not found then raise insufficient_privilege; end if;
 insert into public.sbuild_additional_work_decisions(proposal_id,proposed_by,reviewed_by,outcome,reason)
 values(p_id,author,actor,p_outcome,note) on conflict(proposal_id) do nothing;
 select * into strict saved from public.sbuild_additional_work_decisions where proposal_id=p_id;
 if (saved.reviewed_by,saved.outcome,saved.reason) is distinct from (actor,p_outcome,note) then raise unique_violation; end if;
 return p_id;
end;
$$;
revoke execute on function public.sbuild_propose_additional_work(uuid,uuid,uuid,text,text,numeric,bigint,text),
 public.sbuild_review_additional_work(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_propose_additional_work(uuid,uuid,uuid,text,text,numeric,bigint,text),
 public.sbuild_review_additional_work(uuid,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
