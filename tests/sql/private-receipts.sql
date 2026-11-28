begin;
do $$
begin
  assert not has_function_privilege('anon','public.sbuild_owner_expense_summary(uuid,boolean)','EXECUTE');
  assert not has_column_privilege('authenticated','public.sbuild_expenses','receipt_path','SELECT');
end
$$;

set local role authenticated;
do $$
declare
  actor_no integer;
  project_a constant uuid := '00000000-0000-4000-8000-000000000001';
begin
  for actor_no in 11..18 loop
    perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000' || actor_no::text, true);
    assert (select count(*) from storage.objects) = 0, 'non-owner or inactive owner cannot read files';
    begin
      perform public.sbuild_owner_expense_summary(project_a);
      raise exception 'restricted profile could read receipt metadata';
    exception when insufficient_privilege then null;
    end;
  end loop;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  result jsonb;
begin
  result := public.sbuild_owner_expense_summary('00000000-0000-4000-8000-000000000001');
  assert (result->>'total_amount')::numeric = 25;
  assert jsonb_array_length(result->'items') = 2;
  assert result->'items'->0->>'description' = 'No attachment';
  result := public.sbuild_owner_expense_summary('00000000-0000-4000-8000-000000000001',false);
  assert (result->>'total_amount')::numeric = 25 and jsonb_array_length(result->'items') = 0;
  assert (select count(*) from storage.objects) = 1, 'owner sees only this project’s receipt bucket records';

  insert into storage.objects values ('sbuild-receipts','00000000-0000-4000-8000-000000000001/extra.pdf');
  assert (select count(*) from storage.objects) = 2, 'owner may upload within the accessible project';
  begin
    perform public.sbuild_owner_expense_summary('00000000-0000-4000-8000-000000000002');
    raise exception 'owner read receipt information from an inaccessible project';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects values ('sbuild-receipts','00000000-0000-4000-8000-000000000002/extra.pdf');
    raise exception 'owner uploaded to an inaccessible project';
  exception when insufficient_privilege then null;
  end;
end
$$;
rollback;
