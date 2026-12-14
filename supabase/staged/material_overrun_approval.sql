-- Apply after material_shipments.sql. Decisions here do not change budget, stock or ledger.
begin;
create table public.sbuild_material_overrun_proposals (
 id uuid primary key,request_id uuid not null references public.sbuild_material_requests(id),
 project_id uuid not null references public.sbuild_projects(id),zone_id uuid not null references public.sbuild_zones(id),
 extra_cents bigint not null check(extra_cents between 1 and 100000000000000),
 reason text not null check(char_length(reason) between 1 and 1000),
 proposed_by uuid not null references public.sbuild_profiles(user_id),
 proposed_at timestamptz not null default statement_timestamp(),
 unique(id,proposed_by)
);
create index material_overrun_proposals_scope_idx on public.sbuild_material_overrun_proposals(project_id,request_id);
create table public.sbuild_material_overrun_decisions (
 proposal_id uuid primary key,proposed_by uuid not null,
 reviewed_by uuid not null references public.sbuild_profiles(user_id),
 outcome text not null check(outcome in ('accepted','returned')),
 reason text not null check(char_length(reason) between 1 and 1000),
 reviewed_at timestamptz not null default statement_timestamp(),
 check(proposed_by<>reviewed_by),
 foreign key(proposal_id,proposed_by) references public.sbuild_material_overrun_proposals(id,proposed_by)
);
alter table public.sbuild_material_overrun_proposals enable row level security;
alter table public.sbuild_material_overrun_decisions enable row level security;
revoke all on public.sbuild_material_overrun_proposals,public.sbuild_material_overrun_decisions from public,anon,authenticated,service_role;
grant select on public.sbuild_material_overrun_proposals,public.sbuild_material_overrun_decisions to authenticated;
create policy material_overrun_private_read on public.sbuild_material_overrun_proposals for select to authenticated using (
 sbuild_private.can_access_project(project_id) and (proposed_by=(select auth.uid()) or (select sbuild_private.is_owner()))
);
create policy material_overrun_decision_read on public.sbuild_material_overrun_decisions for select to authenticated using (
 exists(select 1 from public.sbuild_material_overrun_proposals p where p.id=proposal_id)
);
create view public.sbuild_material_overrun_history with(security_invoker=true) as
select p.id,p.request_id,p.project_id,p.zone_id,p.extra_cents,'UAH'::text as currency,p.reason,p.proposed_by,p.proposed_at,
 coalesce(d.outcome,'proposed') as status,d.reason as review_reason,d.reviewed_by,d.reviewed_at
from public.sbuild_material_overrun_proposals p left join public.sbuild_material_overrun_decisions d on d.proposal_id=p.id;
revoke all on public.sbuild_material_overrun_history from public,anon,authenticated,service_role;
grant select on public.sbuild_material_overrun_history to authenticated;

create function public.sbuild_propose_material_overrun(p_id uuid,p_request_id uuid,p_extra_cents bigint,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 request public.sbuild_material_requests%rowtype;
 saved public.sbuild_material_overrun_proposals%rowtype;
 note text := btrim(p_reason,E' \r\n\t');
begin
 select * into request from public.sbuild_material_requests where id=p_request_id for share;
 if not found or sbuild_private.can_manage_material_shipment(request.project_id,p_request_id) is distinct from true
 then raise insufficient_privilege; end if;
 select * into saved from public.sbuild_material_overrun_proposals where id=p_id;
 if found then
   if (saved.request_id,saved.extra_cents,saved.reason,saved.proposed_by)
      is distinct from (p_request_id,p_extra_cents,note,actor) then raise unique_violation; end if;
   return p_id;
 end if;
 if request.status not in ('approved','ordered','delivered') or not exists (
    select 1 from public.sbuild_zones z where z.id=request.zone_id and z.project_id=request.project_id
 ) then raise check_violation using message='Use an approved request with a zone in its project'; end if;
 insert into public.sbuild_material_overrun_proposals(id,request_id,project_id,zone_id,extra_cents,reason,proposed_by)
 values(p_id,p_request_id,request.project_id,request.zone_id,p_extra_cents,note,actor) on conflict(id) do nothing;
 select * into strict saved from public.sbuild_material_overrun_proposals where id=p_id;
 if (saved.request_id,saved.extra_cents,saved.reason,saved.proposed_by)
    is distinct from (p_request_id,p_extra_cents,note,actor) then raise unique_violation; end if;
 return p_id;
end;
$$;
create function public.sbuild_review_material_overrun(p_id uuid,p_outcome text,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 proposal public.sbuild_material_overrun_proposals%rowtype;
 saved public.sbuild_material_overrun_decisions%rowtype;
 note text := btrim(p_reason,E' \r\n\t');
begin
 if actor is null or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
 select * into proposal from public.sbuild_material_overrun_proposals p where p.id=p_id and p.proposed_by<>actor
   and sbuild_private.can_access_project(p.project_id) is true for update;
 if not found then raise insufficient_privilege; end if;
 if not exists(select 1 from public.sbuild_material_overrun_decisions where proposal_id=p_id) then
   perform 1 from public.sbuild_material_requests r where r.id=proposal.request_id and r.project_id=proposal.project_id
     and r.zone_id=proposal.zone_id and r.status in ('approved','ordered','delivered') for share;
   if not found then raise check_violation using message='The underlying material request is no longer approved'; end if;
 end if;
 insert into public.sbuild_material_overrun_decisions(proposal_id,proposed_by,reviewed_by,outcome,reason)
 values(p_id,proposal.proposed_by,actor,p_outcome,note) on conflict(proposal_id) do nothing;
 select * into strict saved from public.sbuild_material_overrun_decisions where proposal_id=p_id;
 if (saved.reviewed_by,saved.outcome,saved.reason) is distinct from (actor,p_outcome,note) then raise unique_violation; end if;
 return p_id;
end;
$$;
revoke execute on function public.sbuild_propose_material_overrun(uuid,uuid,bigint,text),
 public.sbuild_review_material_overrun(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_propose_material_overrun(uuid,uuid,bigint,text),
 public.sbuild_review_material_overrun(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
