begin;
do $$ begin
  if current_database() <> 'sbuild_owner_daily_summary_test'
    or to_regclass('sbuild_private.telegram_notification_bindings') is null
    or exists (select 1 from sbuild_private.project_notification_events) then
    raise exception 'Use the fresh disposable owner notification fixture';
  end if;
end $$;
insert into sbuild_private.telegram_notification_bindings (user_id, private_chat_id, verified_at, enabled)
values ('00000000-0000-4000-8000-000000000011','10001',clock_timestamp() - interval '1 second',true);
select sbuild_private.enqueue_project_notification('assignment', gen_random_uuid(),
 '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','direct','{}'::jsonb)
from generate_series(1,48);
commit;
