-- Distinguish private expense images without changing existing publication contracts.
begin;

alter table public.sbuild_expenses add column document_type text
  check (document_type in ('receipt','invoice','delivery_note'));
alter table sbuild_private.client_operation_receipts add column document_type text
  check (document_type in ('receipt','invoice','delivery_note'));
grant insert (document_type) on public.sbuild_expenses to authenticated;

create function sbuild_private.enforce_expense_document_type()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.document_type is not distinct from old.document_type
    and (new.document_type is null or (new.receipt_path,new.project_id)
      is not distinct from (old.receipt_path,old.project_id)) then
    return new;
  end if;
  if tg_op = 'INSERT' and new.document_type is null then return new; end if;
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(new.project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only an active project owner can classify an expense document';
  end if;
  if new.document_type is not null and (left(new.receipt_path,37) is distinct from new.project_id::text || '/'
    or length(new.receipt_path) <= 37) then
    raise check_violation using message = 'The expense document must use the project’s private attachment path';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_expense_document_type() from public,anon,authenticated,service_role;
create trigger enforce_expense_document_type before insert or update of document_type,receipt_path,project_id
  on public.sbuild_expenses for each row execute function sbuild_private.enforce_expense_document_type();

create function sbuild_private.snapshot_client_operation_document_type()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- The publisher has already locked and validated this expense. Copy its type rather
  -- than accepting one from the caller or inspecting a potentially misleading filename.
  select coalesce(expense.document_type,'receipt') into strict new.document_type
  from public.sbuild_expenses expense
  join sbuild_private.client_operations operation on operation.id = new.operation_id
  where expense.id = new.receipt_id and expense.project_id = operation.project_id
    and expense.receipt_path = new.source_path;
  return new;
end;
$$;
revoke execute on function sbuild_private.snapshot_client_operation_document_type() from public,anon,authenticated,service_role;
create trigger snapshot_client_operation_document_type before insert on sbuild_private.client_operation_receipts
  for each row execute function sbuild_private.snapshot_client_operation_document_type();

create function public.sbuild_client_operation_document_candidates(project uuid,start_day date,end_day date)
returns table(receipt_id uuid,receipt_date date,storage_path text,document_type text)
language sql stable security definer set search_path = '' as $$
  select candidate.receipt_id,candidate.receipt_date,candidate.storage_path,coalesce(expense.document_type,'receipt')
  from public.sbuild_client_operation_receipt_candidates(project,start_day,end_day) candidate
  join public.sbuild_expenses expense on expense.id = candidate.receipt_id and expense.project_id = project
  order by candidate.receipt_date,candidate.receipt_id
$$;

create function public.sbuild_client_operation_documents(project uuid,start_day date,end_day date)
returns table(operation_id uuid,receipt_date date,image_base64 text,document_type text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read published documents';
  end if;
  return query
    select receipt.operation_id,receipt.receipt_date,replace(encode(receipt.reviewed_png,'base64'),chr(10),''),
      coalesce(receipt.document_type,'receipt')
    from sbuild_private.client_operation_receipts receipt
    join sbuild_private.client_operation_publications pub on pub.operation_id = receipt.operation_id
    join sbuild_private.client_operations operation on operation.id = pub.operation_id
    where operation.project_id = project and pub.period_start = start_day and pub.period_end = end_day
    order by receipt.receipt_date,receipt.receipt_id;
end;
$$;
revoke execute on function public.sbuild_client_operation_document_candidates(uuid,date,date),
  public.sbuild_client_operation_documents(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_client_operation_document_candidates(uuid,date,date),
  public.sbuild_client_operation_documents(uuid,date,date) to authenticated;

notify pgrst, 'reload schema';
commit;
