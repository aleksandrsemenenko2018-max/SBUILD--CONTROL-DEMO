-- Rollback-only tests after the staged work/project workflow fixture.
begin;
insert into public.sbuild_projects(id,name) values
 ('00000000-0000-4000-8000-000000009301','Issue project'),
 ('00000000-0000-4000-8000-000000009302','Different issue project');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009310','Director','owner',true),
 ('00000000-0000-4000-8000-000000009311','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000009312','Active member','worker',true),
 ('00000000-0000-4000-8000-000000009313','Other project member','worker',true),
 ('00000000-0000-4000-8000-000000009314','Disabled member','worker',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009301','00000000-0000-4000-8000-000000009311'),
 ('00000000-0000-4000-8000-000000009301','00000000-0000-4000-8000-000000009312'),
 ('00000000-0000-4000-8000-000000009302','00000000-0000-4000-8000-000000009313'),
 ('00000000-0000-4000-8000-000000009301','00000000-0000-4000-8000-000000009314');

-- Give project members a fixture update path for ordinary status. The new trigger,
-- not fixture RLS, must reject a worker's assignee change.
alter table public.sbuild_issues enable row level security;
grant select,insert,update on public.sbuild_issues to authenticated;
create policy fixture_issue_test_access on public.sbuild_issues for all to authenticated
  using (sbuild_private.can_access_project(project_id)) with check (sbuild_private.can_access_project(project_id));

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009312',true);
insert into public.sbuild_issues(id,project_id,status)
values ('00000000-0000-4000-8000-000000009321','00000000-0000-4000-8000-000000009301','open');
do $$
begin
  begin
    update public.sbuild_issues set assigned_to = auth.uid() where id = '00000000-0000-4000-8000-000000009321';
    raise exception 'A project worker assigned an issue to themselves';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.sbuild_issues(id,project_id,status,assigned_to)
    values ('00000000-0000-4000-8000-000000009322','00000000-0000-4000-8000-000000009301','open',auth.uid());
    raise exception 'A worker bypassed assignment controls at creation';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009311',true);
do $$
declare
  issue constant uuid := '00000000-0000-4000-8000-000000009321';
  assigned constant uuid := '00000000-0000-4000-8000-000000009312';
  invalid_recipient uuid;
begin
  foreach invalid_recipient in array array[
    '00000000-0000-4000-8000-000000009313','00000000-0000-4000-8000-000000009314']::uuid[] loop
    begin
      update public.sbuild_issues set assigned_to = invalid_recipient where id = issue;
      raise exception 'An out-of-project or inactive assignee was accepted';
    exception when check_violation then null; end;
  end loop;
  update public.sbuild_issues set assigned_to = assigned,status = 'assigned' where id = issue;
  assert exists (select 1 from public.sbuild_issues where id = issue and assigned_to = assigned and status = 'assigned');
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009310',true);
do $$
begin
  begin
    update public.sbuild_issues set project_id = '00000000-0000-4000-8000-000000009302'
      where id = '00000000-0000-4000-8000-000000009321';
    raise exception 'Moving an issue kept a foreign assignee';
  exception when check_violation then null; end;
end;
$$;

-- Membership may later be revoked. An unchanged old link must not prevent status changes.
reset role;
update public.sbuild_profiles set active = false where user_id = '00000000-0000-4000-8000-000000009312';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009311',true);
update public.sbuild_issues set status = 'in_progress',assigned_to = '00000000-0000-4000-8000-000000009312'
where id = '00000000-0000-4000-8000-000000009321';
do $$
begin
  assert exists (select 1 from public.sbuild_issues where id = '00000000-0000-4000-8000-000000009321'
    and status = 'in_progress' and assigned_to = '00000000-0000-4000-8000-000000009312');
end;
$$;
update public.sbuild_issues set assigned_to = null where id = '00000000-0000-4000-8000-000000009321';
do $$
begin
  assert exists (select 1 from public.sbuild_issues where id = '00000000-0000-4000-8000-000000009321' and assigned_to is null);
end;
$$;
rollback;
