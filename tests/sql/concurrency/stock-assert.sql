do $$
declare
  balance numeric;
  issues bigint;
begin
  select sum(quantity), count(*) filter (where kind = 'issue') into balance, issues
  from public.sbuild_inventory_movements
  where project_id = '00000000-0000-4000-8000-000000000010' and material_name = 'Synthetic concurrency mortar';
  if balance is distinct from 0::numeric or issues <> 5 then
    raise exception 'Competing issues should consume the 10 kg once: balance %, issues %', balance, issues;
  end if;
end;
$$;
