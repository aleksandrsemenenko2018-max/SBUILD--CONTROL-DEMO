-- Optional candidate list for the owner’s local customer report assembly.
begin;

create function sbuild_private.client_report_receipt_candidates(p_project_id uuid, p_start date)
returns table (receipt_id uuid, receipt_date date, storage_path text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or (select sbuild_private.is_owner()) is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only an active project owner can review report receipts';
  end if;
  if p_start is null or not isfinite(p_start) then
    raise invalid_parameter_value using message = 'A finite report start date is required';
  end if;
  return query
  select expense.id, expense.incurred_on, expense.receipt_path
  from public.sbuild_expenses expense
  where expense.project_id = p_project_id
    and expense.incurred_on between p_start and p_start + 6
    and left(expense.receipt_path, 37) = p_project_id::text || '/'
    and substring(expense.receipt_path from 38) ~* '^[a-z0-9][a-z0-9._-]*[.](jpe?g|png|webp)$'
  order by expense.incurred_on, expense.id;
end;
$$;

create function public.sbuild_client_report_receipt_candidates(p_project_id uuid, p_start date)
returns table (receipt_id uuid, receipt_date date, storage_path text)
language sql stable security invoker set search_path = ''
as $$ select * from sbuild_private.client_report_receipt_candidates(p_project_id,p_start) $$;

revoke execute on function sbuild_private.client_report_receipt_candidates(uuid,date) from public, anon;
revoke execute on function public.sbuild_client_report_receipt_candidates(uuid,date) from public, anon;
grant execute on function sbuild_private.client_report_receipt_candidates(uuid,date) to authenticated;
grant execute on function public.sbuild_client_report_receipt_candidates(uuid,date) to authenticated;

commit;
