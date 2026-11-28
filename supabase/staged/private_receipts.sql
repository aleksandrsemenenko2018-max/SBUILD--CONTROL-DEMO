-- Stage with the owner expense UI. Storage remains private and authenticated.
begin;

create function sbuild_private.owner_expense_summary(p_project_id uuid, p_include_items boolean default true)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if (select auth.uid()) is null or (select sbuild_private.is_owner()) is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only an active owner can read project receipts';
  end if;

  select jsonb_build_object(
    'total_amount', coalesce((
      select sum(expense.amount) from public.sbuild_expenses expense
      where expense.project_id = p_project_id
    ), 0),
    'items', case when p_include_items is true then coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.incurred_on desc, recent.id desc)
      from (
        select expense.id, expense.description, expense.amount, expense.incurred_on, expense.receipt_path
        from public.sbuild_expenses expense
        where expense.project_id = p_project_id
        order by expense.incurred_on desc, expense.id desc
        limit 50
      ) recent
    ), '[]'::jsonb) else '[]'::jsonb end
  ) into result;
  return result;
end;
$$;

create function public.sbuild_owner_expense_summary(p_project_id uuid, p_include_items boolean default true)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select sbuild_private.owner_expense_summary(p_project_id, p_include_items) $$;

revoke execute on function sbuild_private.owner_expense_summary(uuid,boolean) from public, anon;
revoke execute on function public.sbuild_owner_expense_summary(uuid,boolean) from public, anon;
grant execute on function sbuild_private.owner_expense_summary(uuid,boolean) to authenticated;
grant execute on function public.sbuild_owner_expense_summary(uuid,boolean) to authenticated;

drop policy if exists sbuild_receipts_owner_read on storage.objects;
drop policy if exists sbuild_receipts_owner_upload on storage.objects;
drop policy if exists sbuild_receipts_owner_delete on storage.objects;
create policy sbuild_receipts_owner_read on storage.objects for select to authenticated
  using (
    bucket_id = 'sbuild-receipts' and (select sbuild_private.is_owner())
    and exists (
      select 1 from public.sbuild_projects p
      where p.id::text = (storage.foldername(objects.name))[1]
        and sbuild_private.can_access_project(p.id)
    )
  );
create policy sbuild_receipts_owner_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'sbuild-receipts' and (select sbuild_private.is_owner())
    and exists (
      select 1 from public.sbuild_projects p
      where p.id::text = (storage.foldername(objects.name))[1]
        and sbuild_private.can_access_project(p.id)
    )
  );
create policy sbuild_receipts_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'sbuild-receipts' and (select sbuild_private.is_owner())
    and exists (
      select 1 from public.sbuild_projects p
      where p.id::text = (storage.foldername(objects.name))[1]
        and sbuild_private.can_access_project(p.id)
    )
  );

commit;
