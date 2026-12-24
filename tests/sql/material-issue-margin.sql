-- Run after the standard work-assignments, client-report-snapshot and warehouse table fixtures.
begin;

insert into public.sbuild_inventory_movements
  (project_id, kind, quantity, purchase_price, customer_price, created_at)
values
  ('00000000-0000-4000-8000-000000000901', 'issue', -2.5, 4.01, 8.25, '2026-01-09 22:00:00+00'),
  ('00000000-0000-4000-8000-000000000901', 'issue', -1, 9.01, 1.25, '2026-01-10 21:59:59+00'),
  ('00000000-0000-4000-8000-000000000901', 'issue', -1, 0, 25, '2026-01-10 12:00:00+00'),
  ('00000000-0000-4000-8000-000000000901', 'issue', -1, 30, null, '2026-01-10 12:00:00+00'),
  ('00000000-0000-4000-8000-000000000901', 'receipt', 25, 20, 30, '2026-01-10 12:00:00+00'),
  ('00000000-0000-4000-8000-000000000901', 'writeoff', -1, 20, 30, '2026-01-10 12:00:00+00'),
  ('00000000-0000-4000-8000-000000000901', 'transfer', -1, 20, 30, '2026-01-10 12:00:00+00'),
  ('00000000-0000-4000-8000-000000000901', 'transfer_in', 1, 20, 30, '2026-01-10 12:00:00+00'),
  ('00000000-0000-4000-8000-000000000901', 'issue', -1, 1, 2, '2026-01-10 22:00:00+00'),
  ('00000000-0000-4000-8000-000000000902', 'issue', -9, 2, 3, '2026-01-10 12:00:00+00');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000911', true);
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000000901';
  summary record;
begin
  select * into strict summary from public.sbuild_material_issue_margin(project, '2026-01-10', '2026-01-10');
  assert (summary.priced_issues, summary.unpriced_issues) = (2::bigint, 2::bigint);
  assert (summary.cost_cents, summary.customer_value_cents, summary.margin_cents) = ('1904', '2188', '284');
  select * into strict summary from public.sbuild_material_issue_margin(project, '2026-01-11', '2026-01-11');
  assert (summary.priced_issues, summary.unpriced_issues, summary.margin_cents) = (1::bigint, 0::bigint, '100');
  select * into strict summary from public.sbuild_material_issue_margin(project, '2026-01-12', '2026-01-12');
  assert (summary.priced_issues, summary.unpriced_issues, summary.margin_cents) = (0::bigint, 0::bigint, '0');
  begin
    perform public.sbuild_material_issue_margin(project, '2026-01-11', '2026-01-10');
    raise exception 'Reversed period was accepted';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

do $$
declare
  user_id uuid;
begin
  foreach user_id in array array[
    '00000000-0000-4000-8000-000000000912', '00000000-0000-4000-8000-000000000913'
  ]::uuid[] loop
    perform set_config('request.jwt.claim.sub', user_id::text, true);
    begin
      perform public.sbuild_material_issue_margin('00000000-0000-4000-8000-000000000901', '2026-01-10', '2026-01-10');
      raise exception 'Warehouse prices were shared with an inactive owner or worker';
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;

rollback;
