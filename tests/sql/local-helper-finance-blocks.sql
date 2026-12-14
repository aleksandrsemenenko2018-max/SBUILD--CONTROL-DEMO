-- Use work-assignments + client snapshot fixtures.
begin;
insert into public.sbuild_profiles values ('00000000-0000-4000-8000-000000009994','Client','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000912'),
 ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000009994');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ declare p constant uuid := '00000000-0000-4000-8000-000000000901'; begin
 assert public.sbuild_record_blocked_financial_question(p);
 assert public.sbuild_record_blocked_financial_question(p);
 begin
   perform public.sbuild_record_blocked_financial_question('00000000-0000-4000-8000-000000000902');
   raise exception 'Foreign event written';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_owner_financial_question_blocks(p);
   raise exception 'Worker read private events';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009994',true);
do $$ begin
 begin
   perform public.sbuild_record_blocked_financial_question('00000000-0000-4000-8000-000000000901');
   raise exception 'Client fabricated an internal event';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare p constant uuid := '00000000-0000-4000-8000-000000000901'; row_data record; begin
 select * into strict row_data from public.sbuild_owner_financial_question_blocks(p,1);
 assert row_data.event_minute=date_trunc('minute',row_data.event_minute,'UTC');
 assert row_data.event_code='financial_question_blocked';
 assert to_jsonb(row_data)-array['event_minute','event_code','project_id']='{}'::jsonb;
 assert not exists(select 1 from public.sbuild_owner_financial_question_blocks('00000000-0000-4000-8000-000000000902'));
 begin
   perform public.sbuild_owner_financial_question_blocks(p,101);
   raise exception 'Unbounded read accepted';
 exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
 assert (select count(*) from sbuild_private.local_helper_finance_blocks)=1;
 assert not has_function_privilege('anon','public.sbuild_record_blocked_financial_question(uuid)','EXECUTE');
end $$;
rollback;
