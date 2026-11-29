do $$
begin
  if (select count(*) from sbuild_private.project_notification_events) <> 48
    or exists (select 1 from sbuild_private.project_notification_events
      where state <> 'completed' or attempts <> 1)
    or (select count(*) from sbuild_private.telegram_notification_deliveries) <> 48
    or exists (select 1 from sbuild_private.telegram_notification_deliveries where state <> 'sent')
    or (select count(distinct telegram_message_id) from sbuild_private.telegram_notification_deliveries) <> 48 then
    raise exception 'Concurrent workers lost or retried a synthetic notification';
  end if;
end;
$$;
