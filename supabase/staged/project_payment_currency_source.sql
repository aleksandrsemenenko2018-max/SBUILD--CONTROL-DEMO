-- Record possession of a historical quote for a manually recorded foreign payment.
-- No conversion is chosen implicitly and no payment is executed.
begin;
create table public.sbuild_project_payment_currency_sources (
 ledger_id uuid primary key references public.sbuild_project_finance_ledger(id),
 project_id uuid not null references public.sbuild_projects(id),
 effective_on date not null check(isfinite(effective_on)),
 currency text not null check(currency in ('USD','EUR','PLN')),
 original_minor bigint not null check(original_minor between 1 and 100000000000000),
 quote_id uuid not null references sbuild_private.project_historical_fx_quotes(operation_id),
 uah_per_unit numeric not null
);
alter table public.sbuild_project_payment_currency_sources enable row level security;
revoke all on public.sbuild_project_payment_currency_sources from public,anon,authenticated,service_role;
grant select on public.sbuild_project_payment_currency_sources to authenticated;
create policy project_payment_source_owner_only on public.sbuild_project_payment_currency_sources
 for select to authenticated using ((select sbuild_private.is_finance_owner()) and sbuild_private.can_access_project(project_id));

create function public.sbuild_record_foreign_customer_payment(
 p_id uuid,p_project_id uuid,p_occurred_on date,p_description text,p_currency text,p_original_minor bigint,p_quote_id uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  quote sbuild_private.project_historical_fx_quotes%rowtype;
  recorded public.sbuild_project_payment_currency_sources%rowtype;
  uah_minor numeric;
begin
  if auth.uid() is null or sbuild_private.is_finance_owner() is distinct from true
     or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
  if p_id is null or p_original_minor is null or p_original_minor not between 1 and 100000000000000
     or p_currency is null or p_currency not in ('USD','EUR','PLN') then raise invalid_parameter_value; end if;
  select * into quote from sbuild_private.project_historical_fx_quotes q
  where (q.operation_id,q.project_id,q.currency,q.effective_on)=(p_quote_id,p_project_id,p_currency,p_occurred_on);
  if not found then raise check_violation using message='Виберіть зафіксований курс валюти цього об’єкта на дату оплати'; end if;
  uah_minor := round(p_original_minor::numeric*quote.uah_per_unit);
  if uah_minor not between 1 and 100000000000000 then raise check_violation using message='Перерахована сума поза допустимими межами'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sbuild:foreign-payment:'||p_id,0));
  select * into recorded from public.sbuild_project_payment_currency_sources s where s.ledger_id=p_id;
  if found then
    if (recorded.project_id,recorded.effective_on,recorded.currency,recorded.original_minor,recorded.quote_id)
       is distinct from (p_project_id,p_occurred_on,p_currency,p_original_minor,p_quote_id) then raise unique_violation; end if;
    -- The unchanged base ledger also compares actor/description/date and returns the same ID.
    return sbuild_private.record_project_finance_entry(p_id,p_project_id,'customer_payment',uah_minor::bigint,p_occurred_on,p_description,null);
  end if;
  -- Claim the new ledger ID using INSERT without conflict handling. An existing legacy
  -- or concurrent entry cannot be relabelled as a foreign-currency payment.
  insert into public.sbuild_project_finance_ledger
    (id,project_id,kind,amount_cents,occurred_on,description,recorded_by)
  values (p_id,p_project_id,'customer_payment',uah_minor::bigint,p_occurred_on,btrim(p_description),(select auth.uid()));
  insert into public.sbuild_project_payment_currency_sources
    (ledger_id,project_id,effective_on,currency,original_minor,quote_id,uah_per_unit)
  values (p_id,p_project_id,p_occurred_on,p_currency,p_original_minor,p_quote_id,quote.uah_per_unit);
  return p_id;
end $$;
revoke execute on function public.sbuild_record_foreign_customer_payment(uuid,uuid,date,text,text,bigint,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_record_foreign_customer_payment(uuid,uuid,date,text,text,bigint,uuid)
 to authenticated;
notify pgrst,'reload schema';
commit;
