-- Read-only comparison. Neither a ledger entry nor a draft is modified by a match.
begin;
create function public.sbuild_compare_cash_projection_to_actual(p_project_id uuid,p_revision integer)
returns table(line_number integer,forecast_date date,direction text,amount_cents text,status text,ledger_id uuid)
language plpgsql stable security definer set search_path='' as $$
declare draft sbuild_private.project_cash_projection_drafts%rowtype;
begin
 if auth.uid() is null or sbuild_private.is_finance_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 select * into draft from sbuild_private.project_cash_projection_drafts d
 where d.project_id=p_project_id and d.owner_id=auth.uid();
 if not found or draft.revision is distinct from p_revision then raise serialization_failure; end if;
 return query
 with lines as (
  select m.n::integer pos,(m.value->>'date')::date as planned_on,m.value->>'direction' dir,
   (m.value->>'amountCents')::bigint cents
  from jsonb_array_elements(draft.movements) with ordinality m(value,n)
 ), plan as (
  select *,count(*) over(partition by planned_on,dir,cents) repetitions from lines
 )
 select p.pos,p.planned_on,p.dir,p.cents::text,
   case when coalesce(array_length(actual.matches,1),0)=0 then 'unmatched'
        when p.repetitions<>1 or array_length(actual.matches,1)<>1 then 'ambiguous'
        else 'single' end,
   case when p.repetitions=1 and array_length(actual.matches,1)=1 then actual.matches[1] end
 from plan p
 cross join lateral (select array_agg(found.id) as matches from (
   select a.id from public.sbuild_project_finance_ledger a
   where a.project_id=p_project_id and a.occurred_on=p.planned_on and a.amount_cents=p.cents
     and ((p.dir='inflow' and a.kind in ('customer_payment','customer_advance'))
          or (p.dir='outflow' and a.kind in ('transport_expense','customer_refund')))
     and not exists(select 1 from public.sbuild_project_finance_ledger reverse where reverse.reverses_entry_id=a.id)
   order by a.id limit 2
 ) found) actual
 order by p.pos;
end $$;
revoke execute on function public.sbuild_compare_cash_projection_to_actual(uuid,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_compare_cash_projection_to_actual(uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
