-- Run after the delegation fixture, with this stage installed.
begin;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000009601'),('00000000-0000-4000-8000-000000009602');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009610','Return supervisor','foreman',true),
 ('00000000-0000-4000-8000-000000009611','Report author','worker',true),
 ('00000000-0000-4000-8000-000000009612','Different project supervisor','foreman',true),
 ('00000000-0000-4000-8000-000000009613','Final reviewer','owner',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009601','00000000-0000-4000-8000-000000009610'),
 ('00000000-0000-4000-8000-000000009601','00000000-0000-4000-8000-000000009611'),
 ('00000000-0000-4000-8000-000000009602','00000000-0000-4000-8000-000000009612');

select set_config('test.return.report','00000000-0000-4000-8000-000000009621',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009611',true);
insert into public.sbuild_work_reports (id,project_id,worker_id,status,description,quantity)
values (current_setting('test.return.report')::uuid,'00000000-0000-4000-8000-000000009601',
  auth.uid(),'submitted','Wall preparation',95);

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009610',true);
update public.sbuild_work_reports set status = 'foreman_approved',foreman_approved_by = auth.uid()
where id = current_setting('test.return.report')::uuid;
do $$
declare
  report_id constant uuid := current_setting('test.return.report')::uuid;
begin
  begin
    perform public.sbuild_return_work_report(report_id,E' \n\t ');
    raise exception 'Blank return reason was accepted';
  exception when check_violation then
    if sqlerrm <> 'Enter a return reason of 1–1000 characters' then raise; end if;
  end;
  begin
    update public.sbuild_work_reports set status = 'returned',foreman_approved_by = null,
      return_reason = 'Try changing quantity while returning',quantity = 98 where id = report_id;
    raise exception 'Returning a report could edit its work quantity';
  exception when check_violation then
    if sqlerrm <> 'Returning a report cannot change its contents' then raise; end if;
  end;
  assert public.sbuild_return_work_report(report_id,'  Deduct the unprepared section  ');
  assert not public.sbuild_return_work_report(report_id,'Duplicate return');
  assert not public.sbuild_resubmit_work_report(report_id,'Supervisor cannot impersonate author',97);
  assert exists (select 1 from public.sbuild_work_reports r where r.id = report_id and r.status = 'returned'
    and r.quantity = 95 and r.return_reason = 'Deduct the unprepared section' and r.foreman_approved_by is null);
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009612',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_work_report_return_events);
  assert not public.sbuild_resubmit_work_report(current_setting('test.return.report')::uuid,'Foreign correction',97);
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009611',true);
do $$
declare
  target_report constant uuid := current_setting('test.return.report')::uuid;
begin
  assert exists (select 1 from public.sbuild_work_report_return_events e
    where e.report_id = target_report and e.action = 'returned' and e.reason = 'Deduct the unprepared section');
  assert public.sbuild_resubmit_work_report(target_report,'Corrected wall preparation',92);
  assert not public.sbuild_resubmit_work_report(target_report,'Duplicate correction',90);
  begin
    update public.sbuild_work_report_return_events set reason = 'Erase the history';
    raise exception 'The reporter could edit the history';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009613',true);
do $$
begin
  assert not public.sbuild_can_finalize_work_report(current_setting('test.return.report')::uuid);
  begin
    perform public.sbuild_finalize_work_report(current_setting('test.return.report')::uuid);
    raise exception 'Resubmission kept the previous technical approval';
  exception when insufficient_privilege then
    if sqlerrm <> 'An eligible report and current final approval authority are required' then raise; end if;
  end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009610',true);
update public.sbuild_work_reports set status = 'foreman_approved',foreman_approved_by = auth.uid()
where id = current_setting('test.return.report')::uuid;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009613',true);
do $$
declare
  target_report constant uuid := current_setting('test.return.report')::uuid;
begin
  assert public.sbuild_finalize_work_report(target_report);
  assert (select count(*) from public.sbuild_work_report_return_events where report_id = target_report) = 2;
  assert exists (select 1 from public.sbuild_work_report_return_events e
    where e.report_id = target_report and e.action = 'resubmitted'
      and e.actor_id = '00000000-0000-4000-8000-000000009611'
      and e.changes = '{"before":{"description":"Wall preparation","quantity":95},
        "after":{"description":"Corrected wall preparation","quantity":92}}');
  assert exists (select 1 from public.sbuild_work_reports r
    where r.id = target_report and r.status = 'owner_approved' and r.quantity = 92 and r.return_reason is null);
end;
$$;
rollback;
