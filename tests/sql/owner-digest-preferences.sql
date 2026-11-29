begin;

insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000000013','owner',false),
 ('00000000-0000-4000-8000-000000000014','owner',true),
 ('00000000-0000-4000-8000-000000000015','owner',true);
insert into sbuild_private.telegram_notification_bindings (user_id, private_chat_id, verified_at, enabled)
values
 ('00000000-0000-4000-8000-000000000010','1010',clock_timestamp(),true),
 ('00000000-0000-4000-8000-000000000013','1013',clock_timestamp(),true),
 ('00000000-0000-4000-8000-000000000014','1014',clock_timestamp(),false),
 ('00000000-0000-4000-8000-000000000015','1015',clock_timestamp(),true);
insert into sbuild_private.owner_digest_schedule values
 ('00000000-0000-4000-8000-000000000015',18);

do $$
begin
  assert not has_function_privilege('anon','public.sbuild_get_owner_digest_preference()','EXECUTE');
  assert not has_function_privilege('service_role','public.sbuild_set_owner_digest_preference(integer)','EXECUTE');
  assert not has_table_privilege('authenticated','sbuild_private.owner_digest_schedule','SELECT,INSERT,UPDATE,DELETE');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
begin
  begin
    perform public.sbuild_get_owner_digest_preference();
    raise exception 'non-owner read a digest preference';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',true);
do $$
begin
  begin
    perform public.sbuild_set_owner_digest_preference(9);
    raise exception 'inactive owner enabled delivery';
  exception when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000014',true);
do $$
begin
  assert (select local_hour is null and not chat_ready from public.sbuild_get_owner_digest_preference());
  begin
    perform public.sbuild_set_owner_digest_preference(9);
    raise exception 'unavailable personal chat was accepted';
  exception when object_not_in_prerequisite_state then null;
  end;
  assert (select local_hour is null from public.sbuild_set_owner_digest_preference(null));
end
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',true);
do $$
declare
  state record;
begin
  select * into strict state from public.sbuild_get_owner_digest_preference();
  assert to_jsonb(state) = '{"local_hour":null,"chat_ready":true}'::jsonb;
  assert (select local_hour = 0 from public.sbuild_set_owner_digest_preference(0));
  assert (select local_hour = 23 from public.sbuild_set_owner_digest_preference(23));
  begin
    perform public.sbuild_set_owner_digest_preference(24);
    raise exception 'out-of-range hour was accepted';
  exception when invalid_parameter_value then null;
  end;
  assert (select local_hour = 23 from public.sbuild_get_owner_digest_preference());
  assert (select local_hour is null and chat_ready from public.sbuild_set_owner_digest_preference(null));
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000015',true);
do $$
begin
  assert (select local_hour = 18 and chat_ready from public.sbuild_get_owner_digest_preference());
end
$$;
reset role;
do $$
begin
  assert (select count(*) from sbuild_private.owner_digest_schedule) = 1;
  assert (select count(*) from sbuild_private.project_notification_events) = 0,
    'preferences never enqueue or send notifications';
end
$$;
rollback;
