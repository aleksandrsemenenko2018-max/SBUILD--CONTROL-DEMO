-- Run after service_visits.sql using the disposable project and profile fixture.
begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000008771','Service foreman','foreman',true),
 ('00000000-0000-4000-8000-000000008772','Unassigned member','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000008771'),
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000008772'),
 ('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000000912');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_enable_service_project('00000000-0000-4000-8000-000000000903');
select public.sbuild_schedule_service_visit(
 '00000000-0000-4000-8000-000000008773','00000000-0000-4000-8000-000000000903',
 '00000000-0000-4000-8000-000000000912','Service work','2026-03-28');
select public.sbuild_schedule_service_visit(
 '00000000-0000-4000-8000-000000008774','00000000-0000-4000-8000-000000000903',
 '00000000-0000-4000-8000-000000000912','Cancelled visit','2026-03-28');
select public.sbuild_close_service_visit('00000000-0000-4000-8000-000000008774','cancelled');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008771',true);
do $$
declare
  visit constant uuid := '00000000-0000-4000-8000-000000008773';
  spring constant uuid := '00000000-0000-4000-8000-000000008775';
  autumn constant uuid := '00000000-0000-4000-8000-000000008776';
  opaque_id constant uuid := '00000000-0000-4000-8000-000000008777';
begin
  assert public.sbuild_record_service_night_interval(spring,visit,
    '2026-03-28T23:15+02:00','2026-03-29T04:15+03:00') = spring;
  assert public.sbuild_record_service_night_interval(spring,visit,
    '2026-03-28T23:15+02:00','2026-03-29T04:15+03:00') = spring;
  assert exists (select 1 from public.sbuild_service_night_intervals where id = spring
    and ended_at - started_at = interval '4 hours' and local_input_end = '2026-03-29T04:15+03:00');
  begin
    perform public.sbuild_record_service_night_interval(spring,visit,
      '2026-03-28T23:15+02:00','2026-03-29T05:15+03:00');
    raise exception 'A changed payload was accepted as an exact retry';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_record_service_night_interval(opaque_id,visit,
      '2026-03-28T23:30+02:00','2026-03-29T02:30+02:00');
    raise exception 'An overlapping interval was accepted';
  exception when exclusion_violation then null; end;
  begin
    perform public.sbuild_record_service_night_interval(opaque_id,visit,
      '2026-03-28T23:15+02:00','2026-03-29T04:15+03:00');
    raise exception 'An identical interval was accepted under another ID';
  exception when exclusion_violation then null; end;
  begin
    perform public.sbuild_record_service_night_interval(opaque_id,visit,
      '2026-03-28T22:00','2026-03-29T02:20+02:00');
    raise exception 'An offset-less input was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_record_service_night_interval(opaque_id,visit,
      '2026-03-28T22:00+02:00','2026-03-29T04:20+02:00');
    raise exception 'Invalid daylight-saving offset was accepted';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_record_service_night_interval(opaque_id,visit,
      '2026-03-28T22:00+02:00','2026-03-28T23:20+02:00');
    raise exception 'Same-date interval was accepted';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_record_service_night_interval(opaque_id,visit,
      '2026-03-28T22:00+02:00','2026-03-30T01:20+03:00');
    raise exception 'Interval crossing two local midnights was accepted';
  exception when check_violation then null; end;

  assert public.sbuild_record_service_night_interval(autumn,visit,
    '2026-10-24T23:15+03:00','2026-10-25T04:15+02:00') = autumn;
  assert exists (select 1 from public.sbuild_service_night_intervals where id = autumn
    and ended_at - started_at = interval '6 hours');

  perform public.sbuild_close_service_visit(visit,'completed');
  assert public.sbuild_record_service_night_interval(opaque_id,visit,
     '2026-11-12T00:30:00Z','2026-11-13T00:30:00Z','UTC') = opaque_id;
  assert (select count(*) from public.sbuild_service_night_intervals where visit_id = visit) = 3;
  begin
    perform public.sbuild_record_service_night_interval(gen_random_uuid(),'00000000-0000-4000-8000-000000008774',
      '2026-03-28T23:15+02:00','2026-03-29T04:15+03:00');
    raise exception 'Cancelled visit accepted new night work';
  exception when check_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
  assert (select count(*) from public.sbuild_service_night_intervals) = 3;
  begin
    perform public.sbuild_record_service_night_interval(gen_random_uuid(),'00000000-0000-4000-8000-000000008773',
      '2026-11-14T23:00+02:00','2026-11-15T01:00+02:00');
    raise exception 'Assigned worker recorded a managed interval';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.sbuild_service_night_intervals;
    raise exception 'Direct deletion bypassed the visit boundary';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008772',true);
do $$ begin
  assert not exists (select 1 from public.sbuild_service_night_intervals);
end $$;

rollback;
