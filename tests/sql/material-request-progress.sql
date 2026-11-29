-- Run against the disposable warehouse fixture after applying request progress.
begin;
grant usage on schema auth, sbuild_private to authenticated;
alter table public.sbuild_material_requests enable row level security;
alter table public.sbuild_inventory_movements enable row level security;
create policy accepted_request_scope on public.sbuild_material_requests for select to authenticated
  using (sbuild_private.can_manage_project(project_id));
create policy accepted_movement_scope on public.sbuild_inventory_movements for select to authenticated
  using (sbuild_private.can_manage_project(project_id));

insert into public.sbuild_material_requests(id, project_id, zone_id, status)
values ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000011', null, 'approved');
insert into public.sbuild_inventory_movements(project_id, request_id, quantity, kind)
values
 ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000030', 6.5, 'receipt'),
 ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000030', -4, 'issue'),
 ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000030', -5, 'writeoff'),
 ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000030', 100, 'receipt'),
 ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000031', 12, 'receipt');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
do $$ begin
  if (select count(*) from public.sbuild_material_request_progress) <> 1 or not exists (
    select from public.sbuild_material_request_progress where received_quantity = 6.5 and issued_quantity = 4
  ) then raise exception 'Progress must preserve the tenant boundary and count receipt and issue only';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$ begin
  if (select count(*) from public.sbuild_material_request_progress) <> 2 or not exists (
    select from public.sbuild_material_request_progress where received_quantity = 6.5 and issued_quantity = 4
  ) then raise exception 'Even owners must not count movements from a different project for the same request';
  end if;
end $$;
rollback;
