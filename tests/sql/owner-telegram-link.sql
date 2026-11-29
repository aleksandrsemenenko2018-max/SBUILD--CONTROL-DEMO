begin;
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000013','owner',false),
 ('00000000-0000-4000-8000-000000000015','owner',true);
insert into sbuild_private.telegram_notification_bindings values
 ('00000000-0000-4000-8000-000000000010','1010',clock_timestamp(),true),
 ('00000000-0000-4000-8000-000000000015','1015',clock_timestamp(),true);
insert into sbuild_private.owner_digest_schedule values
 ('00000000-0000-4000-8000-000000000010',9),
 ('00000000-0000-4000-8000-000000000015',11);

do $$
begin
  assert not has_function_privilege('anon','public.sbuild_begin_owner_telegram_link()','EXECUTE');
  assert not has_function_privilege('service_role','public.sbuild_begin_owner_telegram_link()','EXECUTE');
  assert not has_function_privilege('authenticated','public.sbuild_redeem_owner_telegram_link(text,text)','EXECUTE');
  assert has_function_privilege('service_role','public.sbuild_redeem_owner_telegram_link(text,text)','EXECUTE');
  assert not has_function_privilege('service_role','public.sbuild_disconnect_owner_telegram()','EXECUTE');
  assert not has_table_privilege('authenticated','sbuild_private.owner_telegram_link_challenges','SELECT');
  assert not has_table_privilege('service_role','sbuild_private.owner_telegram_link_challenges','SELECT');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
begin
  begin
    perform 1 from public.sbuild_begin_owner_telegram_link();
    raise exception 'non-owner created a link challenge';
  exception when insufficient_privilege then null;
  end;
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',true);
do $$
begin
  begin
    perform public.sbuild_disconnect_owner_telegram();
    raise exception 'inactive owner cleared a link';
  exception when insufficient_privilege then null;
  end;
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  oldest text;
  current_code text;
begin
  select code into strict oldest from public.sbuild_begin_owner_telegram_link();
  select code into strict current_code from public.sbuild_begin_owner_telegram_link();
  assert oldest ~ '^[0-9a-f]{32}$' and current_code ~ '^[0-9a-f]{32}$' and oldest <> current_code;
  perform set_config('test.owner_link.first',oldest,true);
  perform set_config('test.owner_link.second',current_code,true);
  assert (select local_hour = 9 and chat_ready from public.sbuild_get_owner_digest_preference()),
    'Generating a challenge does not change the current binding or schedule';
end
$$;

reset role;
do $$
begin
  assert (select count(*) from sbuild_private.owner_telegram_link_challenges) = 1;
  assert (select code_hash = sha256(convert_to(current_setting('test.owner_link.second'),'UTF8'))
    and expires_at > clock_timestamp() and expires_at <= clock_timestamp() + interval '10 minutes'
    from sbuild_private.owner_telegram_link_challenges);
end
$$;
set local role service_role;
do $$
begin
  assert not public.sbuild_redeem_owner_telegram_link(current_setting('test.owner_link.first'),'2020');
  assert not public.sbuild_redeem_owner_telegram_link(current_setting('test.owner_link.second'),'-100000');
  assert not public.sbuild_redeem_owner_telegram_link(current_setting('test.owner_link.second'),'1015');
end
$$;
reset role;
update sbuild_private.owner_telegram_link_challenges
set expires_at = clock_timestamp() - interval '1 second';
set local role service_role;
do $$
begin
  assert not public.sbuild_redeem_owner_telegram_link(current_setting('test.owner_link.second'),'2020');
end
$$;

set local role authenticated;
do $$
declare
  fresh text;
begin
  select code into strict fresh from public.sbuild_begin_owner_telegram_link();
  perform set_config('test.owner_link.fresh',fresh,true);
end
$$;
set local role service_role;
do $$
begin
  assert public.sbuild_redeem_owner_telegram_link(current_setting('test.owner_link.fresh'),'2020');
  assert not public.sbuild_redeem_owner_telegram_link(current_setting('test.owner_link.fresh'),'2021');
end
$$;
reset role;
do $$
begin
  assert (select count(*) from sbuild_private.telegram_notification_bindings where enabled and private_chat_id = '2020') = 1;
  assert (select count(*) from sbuild_private.telegram_notification_bindings where enabled and private_chat_id = '1015') = 1;
  assert (select count(*) from sbuild_private.owner_digest_schedule) = 1;
end
$$;

set local role authenticated;
do $$
declare
  pending text;
begin
  assert (select local_hour is null and chat_ready from public.sbuild_get_owner_digest_preference());
  assert (select local_hour = 7 and chat_ready from public.sbuild_set_owner_digest_preference(7));
  select code into strict pending from public.sbuild_begin_owner_telegram_link();
  perform set_config('test.owner_link.pending',pending,true);
  assert public.sbuild_disconnect_owner_telegram();
  assert public.sbuild_disconnect_owner_telegram();
  assert (select local_hour is null and not chat_ready from public.sbuild_get_owner_digest_preference());
end
$$;
set local role service_role;
do $$
begin
  assert not public.sbuild_redeem_owner_telegram_link(current_setting('test.owner_link.pending'),'2021');
end
$$;
reset role;
do $$
begin
  assert (select count(*) from sbuild_private.owner_telegram_link_challenges) = 0;
  assert (select count(*) from sbuild_private.telegram_notification_bindings) = 1;
  assert (select count(*) from sbuild_private.owner_digest_schedule) = 1;
  assert (select count(*) from sbuild_private.project_notification_events) = 0;
end
$$;
rollback;
