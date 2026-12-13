-- Use the existing per-operation publication APIs and unchanged reviewed PNG validation.
begin;
alter table public.sbuild_expenses enable row level security;
grant insert (id,project_id,incurred_on,receipt_path) on public.sbuild_expenses to authenticated;
create policy fixture_project_expense_document_insert on public.sbuild_expenses
  for insert to authenticated with check (sbuild_private.can_access_project(project_id));
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000000912');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
insert into public.sbuild_expenses(id,project_id,incurred_on,receipt_path,document_type) values
 ('00000000-0000-4000-8000-000000009732','00000000-0000-4000-8000-000000009701','2026-01-04',
  '00000000-0000-4000-8000-000000009701/image1.jpg','invoice'),
 ('00000000-0000-4000-8000-000000009733','00000000-0000-4000-8000-000000009701','2026-01-04',
  '00000000-0000-4000-8000-000000009701/image2.jpg','delivery_note'),
 ('00000000-0000-4000-8000-000000009734','00000000-0000-4000-8000-000000009702','2026-01-04',
  '00000000-0000-4000-8000-000000009702/image3.jpg','invoice');
insert into public.sbuild_expenses(id,project_id,incurred_on,receipt_path) values
 ('00000000-0000-4000-8000-000000009735','00000000-0000-4000-8000-000000009701','2026-01-04',
  '00000000-0000-4000-8000-000000009701/image4.jpg');

do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  op constant uuid := '00000000-0000-4000-8000-000000009722';
  png constant text := 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAAFElEQVR4nGP4z8DAwMDAxAADAA0HAQAdL1IpAAAAAElFTkSuQmCC';
  start_at constant date := '2026-01-01';
  end_at constant date := '2026-01-07';
begin
  assert (select array_agg(document_type order by receipt_id) from public.sbuild_client_operation_document_candidates(pid,start_at,end_at))
    = array['invoice','delivery_note','receipt'];
  begin
    insert into public.sbuild_expenses(id,project_id,incurred_on,receipt_path,document_type) values
    ('00000000-0000-4000-8000-000000009736',pid,'2026-01-04','00000000-0000-4000-8000-000000009702/foreign.jpg','invoice');
    raise exception 'Expense classification accepted a foreign document path';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_publish_client_operation(op,start_at,end_at,array[]::uuid[],
      jsonb_build_array(jsonb_build_object('receipt_id','00000000-0000-4000-8000-000000009734','image_base64',png)));
    raise exception 'A foreign invoice was published';
  exception when check_violation then null; end;
  assert public.sbuild_publish_client_operation(op,start_at,end_at,array[]::uuid[],(
    select jsonb_agg(jsonb_build_object('receipt_id',candidate.receipt_id,'image_base64',png))
    from public.sbuild_client_operation_document_candidates(pid,start_at,end_at) candidate
  ));
  assert not exists (select 1 from public.sbuild_client_operation_document_candidates(pid,start_at,end_at));
end;
$$;

-- Editing the private source can never reclassify the independently reviewed publication.
reset role;
update public.sbuild_expenses set document_type = 'receipt' where id = '00000000-0000-4000-8000-000000009732';
set local role authenticated;
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
  period_start constant date := '2026-01-01';
  period_end constant date := '2026-01-07';
begin
  assert (select count(*) from public.sbuild_client_operation_documents(pid,period_start,period_end)) = 4;
  assert (select count(*) from public.sbuild_client_operation_receipts(pid,period_start,period_end)) = 4;
  assert (select array_agg(document_type order by document_type)
    from public.sbuild_client_operation_documents(pid,period_start,period_end))
    = array['delivery_note','invoice','receipt','receipt'];
  assert exists (select 1 from public.sbuild_client_operation_documents(pid,period_start,period_end)
    where operation_id = '00000000-0000-4000-8000-000000009721' and document_type = 'receipt');
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000009701';
begin
  begin
    insert into public.sbuild_expenses(id,project_id,incurred_on,receipt_path,document_type) values
    ('00000000-0000-4000-8000-000000009737',pid,'2026-01-04',pid::text || '/typed.jpg','invoice');
    raise exception 'A project worker could classify a private invoice';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_client_operation_document_candidates(pid,'2026-01-01','2026-01-07');
    raise exception 'A project worker could read private document candidates';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_client_operation_documents(pid,'2026-01-01','2026-01-07');
    raise exception 'A project worker could read issued document bytes';
  exception when insufficient_privilege then null; end;
end;
$$;

reset role;
do $$
begin
  assert exists (select 1 from sbuild_private.client_operation_receipts
    where receipt_id = '00000000-0000-4000-8000-000000009731' and document_type is null);
end;
$$;
rollback;
