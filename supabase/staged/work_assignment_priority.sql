-- Managers can flag a new assignment as urgent using the existing scoped creation path.
begin;

alter table public.sbuild_work_assignments add column priority text not null default 'normal'
  check (priority in ('normal','urgent'));
grant insert (priority) on public.sbuild_work_assignments to authenticated;

create function sbuild_private.enforce_work_assignment_priority()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.priority is distinct from old.priority then
    raise check_violation using message = 'Assignment priority is fixed at creation';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_work_assignment_priority() from public,anon,authenticated;
create trigger enforce_work_assignment_priority before update of priority on public.sbuild_work_assignments
  for each row execute function sbuild_private.enforce_work_assignment_priority();

notify pgrst, 'reload schema';
commit;
