-- Preserve existing issue visibility and status rules. Validate only assignment changes.
begin;

create function sbuild_private.enforce_project_issue_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.assigned_to is null then return new; end if;
  else
    if new.assigned_to is not distinct from old.assigned_to
      and (new.assigned_to is null or new.project_id is not distinct from old.project_id) then
      return new;
    end if;
    if sbuild_private.can_manage_project(old.project_id) is distinct from true then
      raise insufficient_privilege using message = 'Only a project manager can change the issue assignee';
    end if;
  end if;

  if (select auth.uid()) is null or sbuild_private.can_manage_project(new.project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project manager can change the issue assignee';
  end if;
  if new.assigned_to is null then return new; end if;

  perform 1 from public.sbuild_project_members member
  join public.sbuild_profiles profile on profile.user_id = member.user_id
  where member.project_id = new.project_id and member.user_id = new.assigned_to and profile.active
  for share of member,profile;
  if not found then
    raise check_violation using message = 'Assign the issue to an active member of the same project';
  end if;
  return new;
end;
$$;

revoke execute on function sbuild_private.enforce_project_issue_assignment() from public,anon,authenticated;
create trigger enforce_project_issue_assignment
  before insert or update of assigned_to,project_id on public.sbuild_issues
  for each row execute function sbuild_private.enforce_project_issue_assignment();

commit;
