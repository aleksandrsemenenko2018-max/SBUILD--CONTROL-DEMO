-- Authenticated profiles and Postgres principals exercise staged policies on a disposable fixture.
begin;
insert into public.sbuild_projects (id,name) values
 ('00000000-0000-4000-8000-000000007101','Matrix home'),
 ('00000000-0000-4000-8000-000000007102','Matrix elsewhere');
insert into public.sbuild_zones (id,project_id,name) values
 ('00000000-0000-4000-8000-000000007111','00000000-0000-4000-8000-000000007101','Home zone'),
 ('00000000-0000-4000-8000-000000007112','00000000-0000-4000-8000-000000007102','Other zone');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000007121','Director','owner',true),
 ('00000000-0000-4000-8000-000000007122','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000007123','Worker','worker',true),
 ('00000000-0000-4000-8000-000000007124','Brigadier','brigadier',true),
 ('00000000-0000-4000-8000-000000007125','Technical director','technical_director',true),
 ('00000000-0000-4000-8000-000000007126','Accountant','accountant',true),
 ('00000000-0000-4000-8000-000000007127','Inactive director','owner',false),
 ('00000000-0000-4000-8000-000000007128','Other-project worker','worker',true);
insert into public.sbuild_project_members (project_id,user_id)
select '00000000-0000-4000-8000-000000007101', user_id from public.sbuild_profiles
where user_id between '00000000-0000-4000-8000-000000007122' and '00000000-0000-4000-8000-000000007127';
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007128');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007121',true);
insert into public.sbuild_work_assignments (project_id,zone_id,assigned_to,title,instruction_text)
select '00000000-0000-4000-8000-000000007101','00000000-0000-4000-8000-000000007111',
  roster.user_id,roster.full_name || ' matrix task','Follow the documented acceptance steps.'
from public.sbuild_work_assignment_roster('00000000-0000-4000-8000-000000007101') roster;
insert into public.sbuild_work_assignments (project_id,zone_id,assigned_to,title,instruction_text)
values ('00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007112',
 '00000000-0000-4000-8000-000000007128','Other matrix task','Follow the documented acceptance steps.');

reset role;
insert into public.sbuild_work_reports (id,project_id,zone_id,worker_id,status,work_date,quantity,worker_rate,client_rate)
values
 ('00000000-0000-4000-8000-000000007131','00000000-0000-4000-8000-000000007101','00000000-0000-4000-8000-000000007111',
  '00000000-0000-4000-8000-000000007123','foreman_approved','2025-06-11',2,73,180),
 ('00000000-0000-4000-8000-000000007132','00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007112',
  '00000000-0000-4000-8000-000000007128','foreman_approved','2025-06-11',3,51,225);
set local role authenticated;
select public.sbuild_set_work_photo_requirements('00000000-0000-4000-8000-000000007131',false,false,false,false,false);
select public.sbuild_set_work_photo_requirements('00000000-0000-4000-8000-000000007132',false,false,false,false,false);
reset role;
update public.sbuild_work_reports set status = 'owner_approved'
where id in ('00000000-0000-4000-8000-000000007131','00000000-0000-4000-8000-000000007132');

set local role service_role;
do $$
begin
  if public.sbuild_capture_client_report_week('2025-06-09','00000000-0000-4000-8000-000000007101') <> 1 then
    raise exception 'Service role could not generate the authorized snapshot';
  end if;
  begin
    perform report from public.sbuild_client_report_snapshots;
    raise exception 'Service role has a direct private snapshot read grant';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

create temp table role_matrix (
  actor uuid, label text, home_tasks integer, other_tasks integer,
  home_earnings numeric, other_earnings numeric, manager boolean, active_owner boolean
) on commit drop;
-- A NULL payout expectation means the function must reject access to that project.
insert into role_matrix values
 ('00000000-0000-4000-8000-000000007121','owner',4,1,146,153,true,true),
 ('00000000-0000-4000-8000-000000007122','foreman',4,0,0,null,true,false),
 ('00000000-0000-4000-8000-000000007123','worker',1,0,146,null,false,false),
 ('00000000-0000-4000-8000-000000007124','brigadier',1,0,0,null,false,false),
 ('00000000-0000-4000-8000-000000007125','technical_director',1,0,0,null,false,false),
 ('00000000-0000-4000-8000-000000007126','accountant',0,0,0,null,false,false),
 ('00000000-0000-4000-8000-000000007127','inactive owner',0,0,null,null,false,false),
 ('00000000-0000-4000-8000-000000007128','other-project worker',0,1,null,153,false,false);
grant select on role_matrix to authenticated;

set local role authenticated;
do $$
declare
  home constant uuid := '00000000-0000-4000-8000-000000007101';
  other constant uuid := '00000000-0000-4000-8000-000000007102';
  subject record;
  access_case record;
  earned numeric;
begin
  for subject in select * from pg_temp.role_matrix loop
    perform set_config('request.jwt.claim.sub',subject.actor::text,true);
    if (select count(*) from public.sbuild_work_assignments t where t.project_id = home) <> subject.home_tasks
      or (select count(*) from public.sbuild_work_assignments t where t.project_id = other) <> subject.other_tasks
      or (select count(*) from public.sbuild_work_assignment_events e
        join public.sbuild_work_assignments t on e.assignment_id = t.id where t.project_id in (home,other))
        <> subject.home_tasks + subject.other_tasks then
      raise exception '% sees wrong assignment or history rows', subject.label;
    end if;

    for access_case in select * from (values (home, subject.home_earnings), (other, subject.other_earnings)) x(pid,expected) loop
      begin
        select coalesce(sum(summary.earned_amount),0) into earned
        from public.sbuild_weekly_payout_summary(access_case.pid,'2025-06-09') summary;
        if earned is distinct from access_case.expected then
          raise exception '% sees incorrect payroll in project %',subject.label,access_case.pid;
        end if;
      exception when insufficient_privilege then
        if access_case.expected is not null then raise; end if;
      end;
    end loop;

    begin
      perform 1 from public.sbuild_owner_daily_summary('2025-06-11',home);
      if not subject.active_owner or not found then raise exception '% has incorrect owner-summary access', subject.label; end if;
    exception when insufficient_privilege then
      if subject.active_owner then raise; end if;
    end;
    if exists (select 1 from public.sbuild_client_report_snapshots where project_id = home) is distinct from subject.active_owner then
      raise exception '% has incorrect client snapshot access',subject.label;
    end if;

    begin
      insert into public.sbuild_work_assignments (project_id,zone_id,assigned_to,title,instruction_text)
      values (home,'00000000-0000-4000-8000-000000007111','00000000-0000-4000-8000-000000007123',
        'Rollback probe','Follow the documented acceptance steps.');
      if not subject.manager then raise exception '% created a manager-only assignment',subject.label; end if;
      raise sqlstate 'P7001'; -- Keep the matrix fixture unchanged for the next actor.
    exception
      when sqlstate 'P7001' then null;
      when insufficient_privilege then if subject.manager then raise; end if;
    end;

    begin
      perform public.sbuild_record_weekly_payout(home,'00000000-0000-4000-8000-000000007123','2025-06-09');
      if not subject.active_owner then raise exception '% recorded an owner-only payment',subject.label; end if;
      raise sqlstate 'P7001';
    exception
      when sqlstate 'P7001' then null;
      when insufficient_privilege then if subject.active_owner then raise; end if;
    end;
  end loop;
end;
$$;
-- Preserve a single worker identity while granting and withdrawing access to
-- one of two assigned sites. Existing assignment history follows the scope.
reset role;
insert into public.sbuild_project_members (project_id,user_id) values
 ('00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007123');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007121',true);
insert into public.sbuild_work_assignments (project_id,zone_id,assigned_to,title,instruction_text)
values ('00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007112',
 '00000000-0000-4000-8000-000000007123','Second site assignment','Follow the documented acceptance steps.');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007123',true);
do $$
declare
  sites constant uuid[] := array['00000000-0000-4000-8000-000000007101'::uuid,
    '00000000-0000-4000-8000-000000007102'::uuid];
begin
  assert (select count(distinct project_id) from public.sbuild_work_assignments
    where project_id = any(sites) and assigned_to = auth.uid()) = 2;
  assert (select count(distinct assignment_id) from public.sbuild_work_assignment_events e
    join public.sbuild_work_assignments t on e.assignment_id = t.id
    where t.project_id = any(sites)) = 2;
  assert not exists (select 1 from public.sbuild_work_assignments
    where project_id = sites[2] and assigned_to <> auth.uid());
end
$$;
reset role;
delete from public.sbuild_project_members
where project_id = '00000000-0000-4000-8000-000000007102'
  and user_id = '00000000-0000-4000-8000-000000007123';
set local role authenticated;
do $$
declare
  home constant uuid := '00000000-0000-4000-8000-000000007101';
  other constant uuid := '00000000-0000-4000-8000-000000007102';
begin
  assert auth.uid() = '00000000-0000-4000-8000-000000007123'::uuid;
  assert exists (select 1 from public.sbuild_work_assignments where project_id = home);
  assert not exists (select 1 from public.sbuild_work_assignments where project_id = other);
  assert (select count(distinct assignment_id) from public.sbuild_work_assignment_events e
    join public.sbuild_work_assignments t on e.assignment_id = t.id
    where t.project_id in (home,other)) = 1;
end
$$;
set local role anon;
do $$ begin
  begin
    perform 1 from public.sbuild_work_assignments;
    raise exception 'Anonymous principal read assignments';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.sbuild_weekly_payout_summary('00000000-0000-4000-8000-000000007101','2025-06-09');
    raise exception 'Anonymous principal executed private payroll';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
