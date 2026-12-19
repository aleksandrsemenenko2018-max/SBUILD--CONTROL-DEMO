-- Rollback-only coverage on the integrated fixture with the scoped question and profile tables.
begin;
insert into public.sbuild_projects(id,name) values
 ('00000000-0000-4000-8000-000000009901','Technical decision site'),
 ('00000000-0000-4000-8000-000000009902','Foreign technical site');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009910','Owner','owner',true),
 ('00000000-0000-4000-8000-000000009911','Field proposer','worker',true),
 ('00000000-0000-4000-8000-000000009912','Designated reviewer','foreman',true),
 ('00000000-0000-4000-8000-000000009913','Foreign foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009914','External customer','customer',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009911'),
 ('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009912'),
 ('00000000-0000-4000-8000-000000009902','00000000-0000-4000-8000-000000009913'),
 ('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009914');
insert into public.sbuild_questions(id,project_id,status) values
 ('00000000-0000-4000-8000-000000009920','00000000-0000-4000-8000-000000009901','answered'),
 ('00000000-0000-4000-8000-000000009921','00000000-0000-4000-8000-000000009902','answered');
select set_config('test.technical.project','00000000-0000-4000-8000-000000009901',true);
select set_config('test.technical.question','00000000-0000-4000-8000-000000009920',true);
select set_config('test.technical.reviewer','00000000-0000-4000-8000-000000009912',true);
select set_config('test.technical.original','00000000-0000-4000-8000-000000009930',true);
select set_config('test.technical.revised','00000000-0000-4000-8000-000000009931',true);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009911',true);
do $$
declare
  pid constant uuid := current_setting('test.technical.project')::uuid;
  source constant uuid := current_setting('test.technical.question')::uuid;
  reviewer constant uuid := current_setting('test.technical.reviewer')::uuid;
  proposal constant uuid := current_setting('test.technical.original')::uuid;
begin
  begin
    perform public.sbuild_propose_technical_decision(proposal,pid,source,auth.uid(),'Self designation');
    raise exception 'Proposer could select themselves';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_propose_technical_decision(proposal,pid,'00000000-0000-4000-8000-000000009921',reviewer,'Foreign source');
    raise exception 'Proposal attached to another project’s question';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_propose_technical_decision(proposal,pid,source,'00000000-0000-4000-8000-000000009913','Foreign reviewer');
    raise exception 'Proposal designated a foreign project manager';
  exception when insufficient_privilege then null; end;
  assert public.sbuild_propose_technical_decision(proposal,pid,source,reviewer,'  Initial technical decision ') = proposal;
  assert public.sbuild_propose_technical_decision(proposal,pid,source,reviewer,'Initial technical decision') = proposal;
  begin
    perform public.sbuild_propose_technical_decision(proposal,pid,source,reviewer,'Changed on retry');
    raise exception 'Proposal retry changed the technical text';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_review_technical_decision(proposal,'approved');
    raise exception 'The proposal author approved its own decision';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009914',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_technical_decision_proposals);
  begin
    perform public.sbuild_propose_technical_decision('00000000-0000-4000-8000-000000009934',
      current_setting('test.technical.project')::uuid,current_setting('test.technical.question')::uuid,
      current_setting('test.technical.reviewer')::uuid,'Customer without internal authorization');
    raise exception 'Project membership accidentally gave a customer technical intake';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009913',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_technical_decision_proposals);
  begin
    perform public.sbuild_review_technical_decision(current_setting('test.technical.original')::uuid,'approved');
    raise exception 'Another project’s manager approved a technical decision';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009910',true);
do $$
begin
  begin
    perform public.sbuild_review_technical_decision(current_setting('test.technical.original')::uuid,'approved');
    raise exception 'An owner bypassed the explicit independent reviewer';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009912',true);
do $$
declare
  proposal constant uuid := current_setting('test.technical.original')::uuid;
begin
  begin
    perform public.sbuild_review_technical_decision(proposal,'returned','   ');
    raise exception 'A technical proposal was returned without a reason';
  exception when invalid_parameter_value then null; end;
  assert public.sbuild_review_technical_decision(proposal,'returned',' Annotate the detail ');
  assert public.sbuild_review_technical_decision(proposal,'returned','Annotate the detail');
  begin
    perform public.sbuild_review_technical_decision(proposal,'approved');
    raise exception 'A replay replaced the recorded outcome';
  exception when unique_violation then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009911',true);
do $$
declare
  pid constant uuid := current_setting('test.technical.project')::uuid;
  source constant uuid := current_setting('test.technical.question')::uuid;
  reviewer constant uuid := current_setting('test.technical.reviewer')::uuid;
  original constant uuid := current_setting('test.technical.original')::uuid;
  revised constant uuid := current_setting('test.technical.revised')::uuid;
begin
  assert public.sbuild_propose_technical_decision(revised,pid,source,reviewer,'Annotated decision',original) = revised;
  assert public.sbuild_propose_technical_decision(revised,pid,source,reviewer,'Annotated decision',original) = revised;
  begin
    perform public.sbuild_propose_technical_decision('00000000-0000-4000-8000-000000009932',
      pid,source,reviewer,'Competing revision',original);
    raise exception 'The same returned proposal received two successors';
  exception when unique_violation then null; end;
  begin
    update public.sbuild_technical_decision_proposals set proposal = 'Rewrite the original' where id = original;
    raise exception 'A browser role rewrote the immutable proposal';
  exception when insufficient_privilege then null; end;
end;
$$;

reset role;
delete from public.sbuild_project_members where project_id = current_setting('test.technical.project')::uuid
  and user_id = current_setting('test.technical.reviewer')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009912',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_technical_decision_reviews);
  begin
    perform public.sbuild_review_technical_decision(current_setting('test.technical.revised')::uuid,'approved');
    raise exception 'A previously assigned reviewer approved after access was revoked';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
insert into public.sbuild_project_members values (current_setting('test.technical.project')::uuid,current_setting('test.technical.reviewer')::uuid);
set local role authenticated;
select public.sbuild_review_technical_decision(current_setting('test.technical.revised')::uuid,'approved');
do $$
begin
  assert (select count(*) from public.sbuild_technical_decision_reviews) = 2;
  assert (select outcome from public.sbuild_technical_decision_reviews where proposal_id = current_setting('test.technical.revised')::uuid) = 'approved';
  assert (select status from public.sbuild_questions where id = current_setting('test.technical.question')::uuid) = 'answered';
end;
$$;
reset role;
do $$
begin
  assert not exists (select 1 from sbuild_private.project_notification_events
    where entity_id in (current_setting('test.technical.question')::uuid,current_setting('test.technical.original')::uuid,
      current_setting('test.technical.revised')::uuid));
end;
$$;
rollback;
