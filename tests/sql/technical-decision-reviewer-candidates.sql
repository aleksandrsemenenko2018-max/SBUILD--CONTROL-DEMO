begin;
insert into public.sbuild_projects(id,name) values
 ('00000000-0000-4000-8000-000000009961','Candidate site'),
 ('00000000-0000-4000-8000-000000009962','Outside site');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009970','Owner','owner',true),
 ('00000000-0000-4000-8000-000000009971','Field worker','worker',true),
 ('00000000-0000-4000-8000-000000009972','Eligible foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009973','Foreign foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009974','Inactive foreman','foreman',false),
 ('00000000-0000-4000-8000-000000009975','Customer','customer',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009961','00000000-0000-4000-8000-000000009971'),
 ('00000000-0000-4000-8000-000000009961','00000000-0000-4000-8000-000000009972'),
 ('00000000-0000-4000-8000-000000009962','00000000-0000-4000-8000-000000009973'),
 ('00000000-0000-4000-8000-000000009961','00000000-0000-4000-8000-000000009974'),
 ('00000000-0000-4000-8000-000000009961','00000000-0000-4000-8000-000000009975');
insert into public.sbuild_questions(id,project_id,status) values
 ('00000000-0000-4000-8000-000000009981','00000000-0000-4000-8000-000000009961','answered'),
 ('00000000-0000-4000-8000-000000009982','00000000-0000-4000-8000-000000009962','answered');
set local role authenticated;
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000009961';
  fixture_reviewers constant uuid[] := array[
    '00000000-0000-4000-8000-000000009970','00000000-0000-4000-8000-000000009971',
    '00000000-0000-4000-8000-000000009972','00000000-0000-4000-8000-000000009973',
    '00000000-0000-4000-8000-000000009974','00000000-0000-4000-8000-000000009975'
  ]::uuid[];
  question constant uuid := '00000000-0000-4000-8000-000000009981';
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009971',true);
  assert (select array_agg(user_id order by user_id) from public.sbuild_technical_decision_reviewers(project,question) where user_id = any(fixture_reviewers))
    = array['00000000-0000-4000-8000-000000009970','00000000-0000-4000-8000-000000009972']::uuid[];
  begin
    perform public.sbuild_technical_decision_reviewers(project,'00000000-0000-4000-8000-000000009982');
    raise exception 'The reviewer list accepted a foreign question';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009972',true);
  assert (select array_agg(user_id) from public.sbuild_technical_decision_reviewers(project,question) where user_id = any(fixture_reviewers))
    = array['00000000-0000-4000-8000-000000009970']::uuid[];
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009975',true);
  begin
    perform public.sbuild_technical_decision_reviewers(project,question);
    raise exception 'The reviewer list was disclosed to a customer member';
  exception when insufficient_privilege then null; end;
end;
$$;
rollback;
