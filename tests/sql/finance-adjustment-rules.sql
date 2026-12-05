-- Run after work-assignments-fixture.sql and finance_adjustment_rules.sql in an isolated database.
begin;

insert into public.sbuild_projects values
  ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.sbuild_profiles values
  ('00000000-0000-4000-8000-000000000010','Active director','owner',true),
  ('00000000-0000-4000-8000-000000000011','Inactive director','owner',false),
  ('00000000-0000-4000-8000-000000000012','Accountant','accountant',true),
  ('00000000-0000-4000-8000-000000000013','Worker','worker',true),
  ('00000000-0000-4000-8000-000000000014','Foreman','foreman',true);
insert into public.sbuild_project_members values
  ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000012'),
  ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013'),
  ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000014');

-- Explicit owner project-access denial is reachable with this synthetic policy.
create or replace function sbuild_private.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select pid = '00000000-0000-4000-8000-000000000001' and exists (
    select 1 from public.sbuild_profiles profile where profile.user_id = auth.uid() and profile.active
  )
$$;

do $$
begin
  assert not has_table_privilege('authenticated','public.sbuild_finance_adjustment_rules','INSERT,UPDATE,DELETE');
  assert not has_table_privilege('authenticated','public.sbuild_finance_adjustment_rule_events','INSERT,UPDATE,DELETE');
  assert not has_function_privilege('anon','public.sbuild_review_finance_adjustment_rule(uuid,integer,boolean,text)','EXECUTE');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  rule constant uuid := '00000000-0000-4000-8000-000000000021';
  project constant uuid := '00000000-0000-4000-8000-000000000001';
begin
  assert public.sbuild_save_finance_adjustment_rule(rule,0,project,'tax','cost_increase','percentage',
    'Documented taxable basis','Tax memo 1',100025,7.1250,null) = 1;
  assert public.sbuild_save_finance_adjustment_rule(rule,0,project,'tax','cost_increase','percentage',
    'Documented taxable basis','Tax memo 1',100025,7.1250,null) = 1;
  assert (select status = 'draft' and amount_cents = 7127 from public.sbuild_finance_adjustment_rules where id = rule);
  assert (select count(*) from public.sbuild_finance_adjustment_rule_events) = 1;
end
$$;

do $$
declare
  actor_no integer;
  blocked constant uuid := '00000000-0000-4000-8000-000000000022';
  existing constant uuid := '00000000-0000-4000-8000-000000000021';
  project constant uuid := '00000000-0000-4000-8000-000000000001';
begin
  for actor_no in 11..14 loop
    perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000' || actor_no,true);
    assert (select count(*) from public.sbuild_finance_adjustment_rules) = 0;
    assert (select count(*) from public.sbuild_finance_adjustment_rule_events) = 0;
    begin
      perform public.sbuild_save_finance_adjustment_rule(blocked,0,project,'tax','cost_increase','fixed',
        'Basis','Record 1',null,null,100);
      raise exception 'Unauthorized profile entered a rule';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.sbuild_review_finance_adjustment_rule(existing,1,true,'Approval');
      raise exception 'Unauthorized profile approved a rule';
    exception when insufficient_privilege then null;
    end;
  end loop;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  rule constant uuid := '00000000-0000-4000-8000-000000000021';
  withholding constant uuid := '00000000-0000-4000-8000-000000000022';
  project constant uuid := '00000000-0000-4000-8000-000000000001';
begin
  begin
    perform public.sbuild_save_finance_adjustment_rule(withholding,0,'00000000-0000-4000-8000-000000000002',
      'tax','cost_increase','fixed','Basis','Record 1',null,null,100);
    raise exception 'Inaccessible project accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_save_finance_adjustment_rule(withholding,0,project,'withholding','cost_increase','fixed',
      'Basis','Record 1',null,null,100);
    raise exception 'A withholding could inflate project costs';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_save_finance_adjustment_rule(withholding,0,project,'withholding','payout_decrease','percentage',
      'Basis','Record 1',1000,null,null);
    raise exception 'Percentage rule inferred a missing rate';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.sbuild_review_finance_adjustment_rule(rule,1,true,'');
    raise exception 'An approval did not require a documented decision';
  exception when invalid_parameter_value then null;
  end;
  assert public.sbuild_review_finance_adjustment_rule(rule,1,false,'Clarify compensation evidence') = 2;
  begin
    perform public.sbuild_review_finance_adjustment_rule(rule,1,true,'Old form');
    raise exception 'A stale revision was approved';
  exception when serialization_failure then null;
  end;
  assert public.sbuild_save_finance_adjustment_rule(rule,2,project,'compensation','cost_decrease','fixed',
    'Reimbursement agreement','Record 2',null,null,500) = 3;
  assert public.sbuild_review_finance_adjustment_rule(rule,3,true,'Director review noting accounting sign') = 4;
  begin
    perform public.sbuild_save_finance_adjustment_rule(rule,4,project,'tax','cost_increase','fixed',
      'Different basis','Record 3',null,null,100);
    raise exception 'Approved configuration could be edited silently';
  exception when check_violation then null;
  end;
  assert public.sbuild_retire_finance_adjustment_rule(rule,4,'Superseded rule') = 5;
  assert public.sbuild_save_finance_adjustment_rule(withholding,0,project,'withholding','payout_decrease','fixed',
      'Confirmed gross basis','Record 4',null,null,325) = 1;
  assert (select amount_cents = 325 and status = 'draft' from public.sbuild_finance_adjustment_rules where id = withholding);
  assert (select array_agg(snapshot->>'status' order by revision) = array['draft','returned','draft','approved','retired']
    from public.sbuild_finance_adjustment_rule_events where rule_id = rule);
end
$$;
rollback;
