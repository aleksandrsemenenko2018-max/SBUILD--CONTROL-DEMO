begin;
insert into public.sbuild_expenses values
  ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000001','private',20,'00000000-0000-4000-8000-000000000001/receipt.png','2026-11-28'),
  ('00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000001','other week',5,'00000000-0000-4000-8000-000000000001/receipt.jpg','2026-11-30'),
  ('00000000-0000-4000-8000-000000000033','00000000-0000-4000-8000-000000000001','outside project',5,'00000000-0000-4000-8000-000000000002/receipt.jpg','2026-11-28'),
  ('00000000-0000-4000-8000-000000000034','00000000-0000-4000-8000-000000000001','external',5,'https://example.invalid/private.png','2026-11-29');
do $$
begin
  assert not has_function_privilege('anon','public.sbuild_client_report_receipt_candidates(uuid,date)','EXECUTE');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
begin
  begin
    perform 1 from public.sbuild_client_report_receipt_candidates('00000000-0000-4000-8000-000000000001','2026-11-23');
    raise exception 'inactive owner obtained receipt candidates';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
do $$
begin
  begin
    perform 1 from public.sbuild_client_report_receipt_candidates('00000000-0000-4000-8000-000000000001','2026-11-23');
    raise exception 'worker obtained receipt candidates';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  result record;
begin
  select * into strict result
  from public.sbuild_client_report_receipt_candidates('00000000-0000-4000-8000-000000000001','2026-11-23');
  assert result.receipt_date = '2026-11-28';
  assert result.storage_path like '%/receipt.png';
  assert not (to_jsonb(result) ? 'amount') and not (to_jsonb(result) ? 'description');
  begin
    perform 1 from public.sbuild_client_report_receipt_candidates('00000000-0000-4000-8000-000000000002','2026-11-23');
    raise exception 'owner obtained candidates from an inaccessible project';
  exception when insufficient_privilege then null;
  end;
end
$$;
rollback;
