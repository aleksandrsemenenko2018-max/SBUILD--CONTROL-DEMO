\set ON_ERROR_STOP on
begin;
-- One Telegram account can be a separate contact on two projects.
update public.sbuild_project_contacts set telegram_chat_id = 'synthetic-chat-id'
where id = '00000000-0000-4000-8000-000000000021';
set local role service_role;
insert into public.sbuild_telegram_send_claims(question_id, attempt_id, state) values (
  '00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-000000000062', 'sending'
),
 ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000061','sending');
do $$
declare
  q uuid := '00000000-0000-4000-8000-000000000032';
  c uuid := '00000000-0000-4000-8000-000000000022';
  designer_question constant uuid := '00000000-0000-4000-8000-000000000031';
  designer_contact constant uuid := '00000000-0000-4000-8000-000000000021';
  claim uuid := '00000000-0000-4000-8000-000000000062';
begin
  perform public.sbuild_finish_telegram_send(q, claim, c, 'synthetic-chat-id', 500);
  if not public.sbuild_save_telegram_reply(q, c, 'synthetic-chat-id', 501, 'Synthetic reply', null, null) then
    raise exception 'reply was not persisted';
  end if;
  if public.sbuild_save_telegram_reply(q, c, 'synthetic-chat-id', 501, 'Synthetic reply', null, null)
      or public.sbuild_save_telegram_reply(q, c, 'wrong-chat', 502, 'Synthetic reply', null, null) then
    raise exception 'duplicate or wrong-chat reply was accepted';
  end if;
  perform public.sbuild_finish_telegram_send(designer_question,
    '00000000-0000-4000-8000-000000000061',designer_contact,'synthetic-chat-id',503);
  if public.sbuild_save_telegram_reply(designer_question,c,'synthetic-chat-id',504,'Contact from the other project',null,null)
    or public.sbuild_save_telegram_reply(designer_question,designer_contact,'synthetic-chat-id',501,'The same incoming message',null,null)
    or (select status from public.sbuild_questions where id = designer_question) is distinct from 'sent' then
    raise exception 'A foreign contact or a replay across questions changed the designer question';
  end if;
  if not public.sbuild_save_telegram_reply(designer_question,designer_contact,'synthetic-chat-id',504,'External designer reply',null,null) then
    raise exception 'The designer reply was denied after rejecting a mismatched contact';
  end if;
  if (select count(*) from public.sbuild_question_messages where question_id=q and telegram_message_id=501) <> 1
      or (select status from public.sbuild_questions where id=q) <> 'answered' then
    raise exception 'unexpected persisted reply state';
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
do $$
begin
  assert (select count(*) from public.sbuild_question_messages where telegram_message_id in (501,504)) = 1;
  assert (select body from public.sbuild_question_messages where telegram_message_id = 504)
    is not distinct from 'External designer reply';
  assert (select status from public.sbuild_questions where id = '00000000-0000-4000-8000-000000000031') = 'answered';
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',true);
do $$
begin
  assert (select count(*) from public.sbuild_question_messages where telegram_message_id in (501,504)) = 1;
  assert not exists (select 1 from public.sbuild_question_messages where telegram_message_id = 504);
end
$$;
do $$ begin
  if has_function_privilege(current_user,
      'public.sbuild_save_telegram_reply(uuid,uuid,text,bigint,text,text,text)', 'EXECUTE') then
    raise exception 'browser role can invoke service-only Telegram RPC';
  end if;
end $$;
rollback;
