-- Records a fixed local policy event without retaining the question or the actor.
begin;
create table sbuild_private.local_helper_finance_blocks (
 project_id uuid not null references public.sbuild_projects(id),
 event_minute timestamptz not null,
 event_code text not null default 'financial_question_blocked' check(event_code='financial_question_blocked'),
 primary key(project_id,event_minute)
);
alter table sbuild_private.local_helper_finance_blocks enable row level security;
revoke all on sbuild_private.local_helper_finance_blocks from public,anon,authenticated,service_role;

create function public.sbuild_record_blocked_financial_question(p_project_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.can_access_project(p_project_id) is distinct from true
   or not exists(select 1 from public.sbuild_projects project where project.id=p_project_id)
   or not exists(select 1 from public.sbuild_profiles p where p.user_id=(select auth.uid()) and p.active
      and p.role in ('owner','foreman','technical_director','commercial_director','brigadier','worker','accountant')) then
   raise insufficient_privilege;
 end if;
 insert into sbuild_private.local_helper_finance_blocks(project_id,event_minute)
 values(p_project_id,date_trunc('minute',statement_timestamp(),'UTC')) on conflict do nothing;
 return true;
end;
$$;
create function public.sbuild_owner_financial_question_blocks(p_project_id uuid,p_limit integer default 30)
returns table(event_minute timestamptz,project_id uuid,event_code text)
language plpgsql stable security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_limit is null or p_limit not between 1 and 100 then raise invalid_parameter_value; end if;
 return query select event.event_minute,event.project_id,event.event_code
 from sbuild_private.local_helper_finance_blocks event where event.project_id=p_project_id
 order by event.event_minute desc limit p_limit;
end;
$$;
revoke execute on function public.sbuild_record_blocked_financial_question(uuid),
 public.sbuild_owner_financial_question_blocks(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_record_blocked_financial_question(uuid),
 public.sbuild_owner_financial_question_blocks(uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
