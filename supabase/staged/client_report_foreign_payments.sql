-- Privacy-limited, read-only original-currency context for already attributed payments.
begin;
create function public.sbuild_client_report_foreign_payments(p_project_id uuid,p_start date,p_end date)
returns table(paid_on date,currency text,original_minor text,booked_uah_cents text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or sbuild_private.is_owner() is distinct from true or
  sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end) or p_end<p_start then
  raise invalid_parameter_value;
 end if;
 return query
 select l.occurred_on,f.currency,f.original_minor::text,l.amount_cents::text
 from sbuild_private.client_report_payment_attributions a
 join public.sbuild_project_finance_ledger l on l.id=a.payment_id and l.project_id=a.project_id and l.kind='customer_payment'
 join public.sbuild_project_payment_currency_sources f on f.ledger_id=l.id and f.project_id=l.project_id and f.effective_on=l.occurred_on
 where (a.project_id,a.period_start,a.period_end)=(p_project_id,p_start,p_end)
 and not exists(select 1 from public.sbuild_project_finance_ledger reverse_row
   where reverse_row.reverses_entry_id=l.id and reverse_row.project_id=l.project_id)
 order by l.occurred_on,l.id;
end $$;
revoke all on function public.sbuild_client_report_foreign_payments(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_client_report_foreign_payments(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
commit;
