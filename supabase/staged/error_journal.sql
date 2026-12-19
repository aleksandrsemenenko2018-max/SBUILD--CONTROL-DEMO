begin;

create table sbuild_private.error_journal (
  occurred_at timestamptz not null,
  module text not null check (module = 'projects'),
  error_code text not null check (error_code = 'LIST_UNAVAILABLE'),
  primary key (occurred_at, module, error_code)
);
alter table sbuild_private.error_journal enable row level security;
revoke all on sbuild_private.error_journal from public, anon, authenticated, service_role;

-- The caller supplies no payload. Aggregate repeated failures within a minute.
create function public.sbuild_record_project_list_error()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.sbuild_profiles profile
    where profile.user_id = (select auth.uid()) and profile.active) then
    raise insufficient_privilege using message = 'An active account is required';
  end if;
  insert into sbuild_private.error_journal (occurred_at, module, error_code)
    values (date_trunc('minute', statement_timestamp(), 'UTC'), 'projects', 'LIST_UNAVAILABLE')
    on conflict do nothing;
end;
$$;

create function public.sbuild_recent_error_journal()
returns table (occurred_at timestamptz, module text, error_code text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'Administrator access required';
  end if;
  return query select entry.occurred_at, entry.module, entry.error_code
    from sbuild_private.error_journal entry order by entry.occurred_at desc limit 50;
end;
$$;
revoke execute on function public.sbuild_record_project_list_error(), public.sbuild_recent_error_journal()
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_record_project_list_error(), public.sbuild_recent_error_journal()
  to authenticated;

commit;
