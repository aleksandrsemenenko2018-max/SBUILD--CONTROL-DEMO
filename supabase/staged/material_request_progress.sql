-- Requires the warehouse movement column grants and existing project row policies.
begin;

create index sbuild_inventory_movements_request_project_idx
  on public.sbuild_inventory_movements(request_id, project_id)
  where request_id is not null and kind in ('receipt', 'issue');

create view public.sbuild_material_request_progress
with (security_invoker = true)
as
select
  request.id as request_id,
  request.project_id,
  coalesce(movement.received, 0) as received_quantity,
  coalesce(movement.issued, 0) as issued_quantity
from public.sbuild_material_requests request
left join lateral (
  select
    sum(quantity) filter (where kind = 'receipt') as received,
    sum(-quantity) filter (where kind = 'issue') as issued
  from public.sbuild_inventory_movements
  where request_id = request.id and project_id = request.project_id
    and kind in ('receipt', 'issue')
) movement on true;

revoke all on public.sbuild_material_request_progress from public, anon, authenticated;
grant select on public.sbuild_material_request_progress to authenticated;

commit;
