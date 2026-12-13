-- Apply after client_purchase_plan.sql in the disposable publication suite.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000009701';
  another_project constant uuid := '00000000-0000-4000-8000-000000009702';
  start_day constant date := '2026-01-01';
  end_day constant date := '2026-01-07';
  item constant jsonb := '{"description":"Ceiling paint","quantity":"3.50","unit":"l","planned_on":"2026-01-09"}';
  baseline_cents numeric;
begin
  select sum(line.subtotal) into baseline_cents from public.sbuild_client_operation_lines(project,start_day,end_day) line;
  assert baseline_cents = 1100;
  begin
    perform public.sbuild_publish_client_purchase_plan(project,start_day,end_day,
      jsonb_build_array(item || '{"purchase_price":1}'));
    raise exception 'A server-side plan accepted a private finance field';
  exception when invalid_parameter_value then null;
  end;
  assert public.sbuild_client_purchase_plan(project,start_day,end_day) = '[]'::jsonb;
  assert public.sbuild_publish_client_purchase_plan(project,start_day,end_day,jsonb_build_array(item));
  assert public.sbuild_publish_client_purchase_plan(project,start_day,end_day,
    jsonb_build_array(item || '{"quantity":3.5}'));
  assert public.sbuild_client_purchase_plan(project,start_day,end_day) =
    '[{"description":"Ceiling paint","quantity":"3.5","unit":"l","planned_on":"2026-01-09"}]'::jsonb;
  assert public.sbuild_client_purchase_plan(project,start_day+1,end_day) = '[]'::jsonb;
  assert public.sbuild_client_purchase_plan(another_project,start_day,end_day) = '[]'::jsonb;
  assert (select sum(line.subtotal) from public.sbuild_client_operation_lines(project,start_day,end_day) line) = baseline_cents;
  begin
    perform public.sbuild_publish_client_purchase_plan(project,start_day,end_day,
      jsonb_build_array(item || '{"quantity":4}'));
    raise exception 'A retry changed an approved purchase plan';
  exception when check_violation then null;
  end;

  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
  begin
    perform public.sbuild_client_purchase_plan(project,start_day,end_day);
    raise exception 'A non-owner read the report purchase plan';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_publish_client_purchase_plan(project,start_day,end_day,jsonb_build_array(item));
    raise exception 'A non-owner approved planned purchases';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
