do $$
declare
  records bigint;
  matching_id uuid;
  amount_paid numeric;
begin
  select count(*), sum(amount) into records, amount_paid from public.sbuild_weekly_payouts
  where project_id = '00000000-0000-4000-8000-000000006101';
  select id into strict matching_id from public.sbuild_weekly_payouts
  where project_id = '00000000-0000-4000-8000-000000006101';
  if records <> 1 or amount_paid is distinct from 300::numeric
    or (select count(*) from public.sbuild_audit_log where entity_table = 'sbuild_weekly_payouts'
      and entity_id = matching_id) <> 1 then
    raise exception '64 payout calls did not converge to one payment and one audit event';
  end if;
end;
$$;
