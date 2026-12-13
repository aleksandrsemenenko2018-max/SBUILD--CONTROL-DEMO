-- List only independent reviewers eligible for the scoped technical question.
begin;

create function public.sbuild_technical_decision_reviewers(p_project_id uuid,p_question_id uuid)
returns table(user_id uuid,full_name text,role text)
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
begin
  if actor is null or sbuild_private.can_use_technical_decisions(p_project_id) is distinct from true
    or not exists (select 1 from public.sbuild_questions question
      where question.id = p_question_id and question.project_id = p_project_id) then
    raise insufficient_privilege using message = 'An internal participant must have access to this project question';
  end if;

  return query
    select profile.user_id,profile.full_name::text,profile.role::text
    from public.sbuild_profiles profile
    where profile.active and profile.user_id <> actor and (
      profile.role = 'owner' or (profile.role = 'foreman' and exists (
        select 1 from public.sbuild_project_members member
        where member.user_id = profile.user_id and member.project_id = p_project_id
      ))
    )
    order by profile.full_name,profile.user_id limit 100;
end;
$$;

revoke execute on function public.sbuild_technical_decision_reviewers(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_technical_decision_reviewers(uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
