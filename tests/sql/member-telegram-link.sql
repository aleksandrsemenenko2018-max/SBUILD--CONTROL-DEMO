-- Run after owner_telegram_link.sql on the disposable owner-summary suite.
begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000021','client',true),
 ('00000000-0000-4000-8000-000000000022','accountant',false);
insert into sbuild_private.telegram_notification_bindings values
 ('00000000-0000-4000-8000-000000000010','1010',clock_timestamp(),true);
insert into sbuild_private.owner_digest_schedule values
 ('00000000-0000-4000-8000-000000000010',9);

do $$ begin
  assert not has_function_privilege('anon','public.sbuild_begin_member_telegram_link()','EXECUTE');
  assert not has_function_privilege('service_role','public.sbuild_member_telegram_link_ready()','EXECUTE');
  assert not has_function_privilege('service_role','public.sbuild_disconnect_member_telegram()','EXECUTE');
  assert not has_function_privilege('authenticated','public.sbuild_redeem_member_telegram_link(text,text)','EXECUTE');
  assert has_function_privilege('service_role','public.sbuild_redeem_member_telegram_link(text,text)','EXECUTE');
  assert not has_table_privilege('authenticated','sbuild_private.member_telegram_link_challenges','SELECT');
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$ begin
  assert not public.sbuild_member_telegram_link_ready();
  begin
    perform public.sbuild_begin_member_telegram_link();
    raise exception 'Owner used member link workflow';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_disconnect_member_telegram();
    raise exception 'Member route disconnected owner';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000022',true);
do $$ begin
  assert not public.sbuild_member_telegram_link_ready();
  begin
    perform public.sbuild_begin_member_telegram_link();
    raise exception 'Inactive member minted link';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('test.member_telegram_old',code,true) from public.sbuild_begin_member_telegram_link();
select set_config('test.member_telegram_worker',code,true) from public.sbuild_begin_member_telegram_link();
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
select set_config('test.member_telegram_client',code,true) from public.sbuild_begin_member_telegram_link();
reset role;
do $$ begin
  assert (select code_hash = sha256(convert_to(current_setting('test.member_telegram_worker'),'UTF8'))
    and expires_at > clock_timestamp() and expires_at <= clock_timestamp() + interval '10 minutes'
    from sbuild_private.member_telegram_link_challenges where user_id='00000000-0000-4000-8000-000000000011');
end $$;
set local role service_role;
do $$ begin
  assert not public.sbuild_redeem_owner_telegram_link(current_setting('test.member_telegram_worker'),'2020');
  assert not public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_old'),'2020');
  assert not public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_worker'),'-10001');
  assert not public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_worker'),'1010');
  assert public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_worker'),'2020');
  assert not public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_worker'),'2021');
  assert not public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_client'),'2020');
end $$;
reset role;
update public.sbuild_profiles set active=false where user_id='00000000-0000-4000-8000-000000000021';
set local role service_role;
do $$ begin
  assert not public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_client'),'2021');
end $$;
reset role;
update public.sbuild_profiles set active=true where user_id='00000000-0000-4000-8000-000000000021';
update sbuild_private.member_telegram_link_challenges set expires_at=clock_timestamp()-interval '1 second'
  where user_id='00000000-0000-4000-8000-000000000021';
set local role service_role;
do $$ begin
  assert not public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_client'),'2021');
end $$;
set local role authenticated;
select set_config('test.member_telegram_client',code,true) from public.sbuild_begin_member_telegram_link();
set local role service_role;
do $$ begin
  assert public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_client'),'2021');
end $$;
set local role authenticated;
do $$ begin assert public.sbuild_member_telegram_link_ready(); end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('test.member_telegram_pending',code,true) from public.sbuild_begin_member_telegram_link();
do $$ begin
  assert public.sbuild_member_telegram_link_ready();
  assert public.sbuild_disconnect_member_telegram();
  assert public.sbuild_disconnect_member_telegram();
  assert not public.sbuild_member_telegram_link_ready();
end $$;
set local role service_role;
do $$ begin
  assert not public.sbuild_redeem_member_telegram_link(current_setting('test.member_telegram_pending'),'2022');
end $$;
reset role;
do $$ begin
  assert (select count(*) from sbuild_private.telegram_notification_bindings)=2;
  assert (select local_hour from sbuild_private.owner_digest_schedule)=9;
  assert not exists (select 1 from sbuild_private.project_notification_events);
end $$;
rollback;
