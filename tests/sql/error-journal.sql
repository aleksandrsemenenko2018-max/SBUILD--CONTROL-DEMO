begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
begin
  perform public.sbuild_record_project_list_error();
  perform public.sbuild_record_project_list_error();
  begin
    perform public.sbuild_recent_error_journal();
    raise exception 'A worker read the error journal';
  exception when insufficient_privilege then null;
  end;
  assert not has_table_privilege('authenticated','sbuild_private.error_journal','SELECT');
  assert not has_table_privilege('authenticated','sbuild_private.error_journal','INSERT');
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$
declare
  event jsonb;
begin
  select to_jsonb(entry) into strict event from public.sbuild_recent_error_journal() entry;
  assert event - array['occurred_at','module','error_code'] = '{}'::jsonb;
  assert event->>'module' = 'projects' and event->>'error_code' = 'LIST_UNAVAILABLE';
  assert (event->>'occurred_at')::timestamptz
    between transaction_timestamp() - interval '1 minute' and statement_timestamp();
  assert to_regprocedure('public.sbuild_record_project_list_error(text)') is null;
end;
$$;
rollback;
