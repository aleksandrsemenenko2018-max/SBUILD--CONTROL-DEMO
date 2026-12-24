-- Independent review of technical proposals attached to scoped project questions.
begin;

create table public.sbuild_technical_decision_proposals (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  question_id uuid not null references public.sbuild_questions(id),
  previous_proposal_id uuid unique references public.sbuild_technical_decision_proposals(id),
  proposed_by uuid not null references public.sbuild_profiles(user_id),
  reviewer_id uuid not null references public.sbuild_profiles(user_id),
  proposal text not null check (char_length(proposal) between 1 and 4000),
  proposed_at timestamptz not null default clock_timestamp(),
  check (proposed_by <> reviewer_id)
);
create index technical_decision_proposals_question_idx
  on public.sbuild_technical_decision_proposals(project_id,question_id,proposed_at,id);

create table public.sbuild_technical_decision_reviews (
  proposal_id uuid primary key references public.sbuild_technical_decision_proposals(id),
  reviewed_by uuid not null references public.sbuild_profiles(user_id),
  outcome text not null check (outcome in ('approved','returned')),
  reason text check (char_length(reason) between 1 and 1000),
  reviewed_at timestamptz not null default clock_timestamp(),
  check (outcome <> 'returned' or reason is not null)
);

alter table public.sbuild_technical_decision_proposals enable row level security;
alter table public.sbuild_technical_decision_reviews enable row level security;
revoke all on public.sbuild_technical_decision_proposals,public.sbuild_technical_decision_reviews
  from public,anon,authenticated,service_role;
grant select on public.sbuild_technical_decision_proposals,public.sbuild_technical_decision_reviews to authenticated;

create function sbuild_private.can_use_technical_decisions(project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select sbuild_private.can_access_project(project) is true and exists (
    select 1 from public.sbuild_profiles profile where profile.user_id = (select auth.uid()) and profile.active
      and profile.role in ('owner','foreman','technical_director','commercial_director','brigadier','worker','accountant')
  )
$$;
revoke execute on function sbuild_private.can_use_technical_decisions(uuid) from public,anon,service_role;
grant execute on function sbuild_private.can_use_technical_decisions(uuid) to authenticated;

create function sbuild_private.lock_technical_decision_reviewer(project uuid,reviewer uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  reviewer_role text;
begin
  select profile.role into reviewer_role from public.sbuild_profiles profile
  where profile.user_id = reviewer and profile.active for share;
  if reviewer_role = 'owner' then return true; end if;
  if reviewer_role is distinct from 'foreman' then return false; end if;
  perform 1 from public.sbuild_project_members member
  where member.project_id = project and member.user_id = reviewer for share;
  return found;
end;
$$;
revoke execute on function sbuild_private.lock_technical_decision_reviewer(uuid,uuid)
  from public,anon,authenticated,service_role;

create policy technical_decision_proposal_read on public.sbuild_technical_decision_proposals for select to authenticated using (
  sbuild_private.can_use_technical_decisions(project_id) and exists (
    select 1 from public.sbuild_questions question
    where question.id = sbuild_technical_decision_proposals.question_id
      and question.project_id = sbuild_technical_decision_proposals.project_id
  )
);
create policy technical_decision_review_read on public.sbuild_technical_decision_reviews for select to authenticated using (
  exists (select 1 from public.sbuild_technical_decision_proposals proposal
    where proposal.id = sbuild_technical_decision_reviews.proposal_id)
);

create function public.sbuild_propose_technical_decision(
  p_id uuid,p_project_id uuid,p_question_id uuid,p_reviewer_id uuid,p_proposal text,p_previous_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  details text := btrim(p_proposal,E' \n\r\t');
  actor_role text;
begin
  if actor is null or sbuild_private.can_use_technical_decisions(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'An active internal project participant must propose the technical decision';
  end if;
  if p_id is null or p_question_id is null or p_reviewer_id is null or p_previous_id = p_id
    or actor = p_reviewer_id or details is null or char_length(details) not between 1 and 4000 then
    raise invalid_parameter_value using message = 'Provide a proposal, source question and separate reviewer';
  end if;

  select profile.role into actor_role from public.sbuild_profiles profile
  where profile.user_id = actor and profile.active for share;
  if not found then raise insufficient_privilege using message = 'An active project participant is required'; end if;
  if actor_role <> 'owner' then
    perform 1 from public.sbuild_project_members member where member.project_id = p_project_id and member.user_id = actor
    for share;
    if not found then raise insufficient_privilege using message = 'Active membership in this project is required'; end if;
  end if;
  if not sbuild_private.can_use_technical_decisions(p_project_id) then
    raise insufficient_privilege using message = 'An active internal project participant is required';
  end if;

  perform 1 from public.sbuild_questions question where question.id = p_question_id and question.project_id = p_project_id
  for share;
  if not found then raise insufficient_privilege using message = 'The source question is unavailable in this project'; end if;
  if not sbuild_private.lock_technical_decision_reviewer(p_project_id,p_reviewer_id) then
    raise insufficient_privilege using message = 'Choose an active eligible project reviewer';
  end if;
  if p_previous_id is not null and not exists (
    select 1 from public.sbuild_technical_decision_proposals previous
    join public.sbuild_technical_decision_reviews review on review.proposal_id = previous.id
    where previous.id = p_previous_id and previous.project_id = p_project_id and previous.question_id = p_question_id
      and previous.proposed_by = actor and review.outcome = 'returned'
  ) then
    raise check_violation using message = 'Revise only your own returned proposal on the same question';
  end if;

  insert into public.sbuild_technical_decision_proposals
    (id,project_id,question_id,previous_proposal_id,proposed_by,reviewer_id,proposal)
    values (p_id,p_project_id,p_question_id,p_previous_id,actor,p_reviewer_id,details)
    on conflict (id) do nothing;
  if not found and not exists (
    select 1 from public.sbuild_technical_decision_proposals item where item.id = p_id
      and row(item.project_id,item.question_id,item.previous_proposal_id,item.proposed_by,item.reviewer_id,item.proposal)
      is not distinct from row(p_project_id,p_question_id,p_previous_id,actor,p_reviewer_id,details)
  ) then
    raise unique_violation using message = 'This operation ID belongs to a different proposal';
  end if;
  return p_id;
end;
$$;

create function public.sbuild_review_technical_decision(
  p_proposal_id uuid,p_outcome text,p_reason text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  note text := nullif(btrim(p_reason,E' \n\r\t'),'');
  proposal_record public.sbuild_technical_decision_proposals%rowtype;
begin
  select * into proposal_record from public.sbuild_technical_decision_proposals proposal
  where proposal.id = p_proposal_id and actor is not null and proposal.reviewer_id = actor
    and actor <> proposal.proposed_by and sbuild_private.can_use_technical_decisions(proposal.project_id)
  for update;
  if not found or not sbuild_private.lock_technical_decision_reviewer(proposal_record.project_id,actor)
    or sbuild_private.can_manage_project(proposal_record.project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only the designated independent project reviewer may decide';
  end if;
  perform 1 from public.sbuild_questions question
  where question.id = proposal_record.question_id and question.project_id = proposal_record.project_id for share;
  if not found then raise insufficient_privilege using message = 'The source question is unavailable in this project'; end if;
  if p_outcome is null or p_outcome not in ('approved','returned')
    or (p_outcome = 'returned' and note is null) or char_length(note) > 1000 then
    raise invalid_parameter_value using message = 'Select a review outcome and provide a reason when returning';
  end if;

  insert into public.sbuild_technical_decision_reviews(proposal_id,reviewed_by,outcome,reason)
    values (p_proposal_id,actor,p_outcome,note)
    on conflict (proposal_id) do nothing;
  if not found and not exists (
    select 1 from public.sbuild_technical_decision_reviews review
    where review.proposal_id = p_proposal_id and review.reviewed_by = actor and review.outcome = p_outcome
      and review.reason is not distinct from note
  ) then
    raise unique_violation using message = 'This review was already recorded with a different outcome or reason';
  end if;
  return true;
end;
$$;

revoke execute on function public.sbuild_propose_technical_decision(uuid,uuid,uuid,uuid,text,uuid),
  public.sbuild_review_technical_decision(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_propose_technical_decision(uuid,uuid,uuid,uuid,text,uuid),
  public.sbuild_review_technical_decision(uuid,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
