-- Uses only the existing UAH project finance ledger, without treating cash flow as profit.
begin;
create function public.sbuild_owner_company_ledger_period(p_from date,p_to date)
returns table(project_id uuid,project_name text,currency text,charged_cents text,paid_cents text,
  advance_cents text,refunded_cents text,transport_cents text,entry_count bigint)
language plpgsql stable security invoker set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.is_finance_owner() is distinct from true then
   raise insufficient_privilege using message='Only an active owner can read the company finance ledger';
 end if;
 if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to<p_from then
   raise invalid_parameter_value using message='Provide an inclusive finite ledger date range';
 end if;
 return query
 select project.id,project.name::text,'UAH'::text,
   coalesce(sum(entry.amount_cents) filter(where entry.kind='customer_charge'),0)::text,
   coalesce(sum(entry.amount_cents) filter(where entry.kind='customer_payment'),0)::text,
   coalesce(sum(entry.amount_cents) filter(where entry.kind='customer_advance'),0)::text,
   coalesce(sum(entry.amount_cents) filter(where entry.kind='customer_refund'),0)::text,
   coalesce(sum(entry.amount_cents) filter(where entry.kind='transport_expense'),0)::text,
   count(*)
 from public.sbuild_project_finance_history entry
 join public.sbuild_projects project on project.id=entry.project_id
 where entry.occurred_on between p_from and p_to and entry.kind<>'reversal' and not entry.reversed
   and sbuild_private.can_access_project(project.id) is true
 group by project.id,project.name
 order by project.name,project.id;
end;
$$;
revoke execute on function public.sbuild_owner_company_ledger_period(date,date) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_owner_company_ledger_period(date,date) to authenticated;
notify pgrst,'reload schema';
commit;
