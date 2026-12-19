-- Internal intake writes a normal scoped project issue and uses the existing notification trigger.
begin;

create table sbuild_private.urgent_service_request_intake (
  issue_id uuid primary key references public.sbuild_issues(id),
  actor_id uuid not null,
  source_payload jsonb not null
);
alter table sbuild_private.urgent_service_request_intake enable row level security;
revoke all on sbuild_private.urgent_service_request_intake from public,anon,authenticated,service_role;

create function public.sbuild_submit_urgent_service_request(
  p_request_id uuid,p_project_id uuid,p_title text,p_description text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  clean_title text := btrim(p_title,E' \n\r\t');
  clean_description text := btrim(p_description,E' \n\r\t');
  payload jsonb;
begin
  if actor is null or sbuild_private.can_access_project(p_project_id) is distinct from true
    or not exists (select 1 from public.sbuild_profiles profile
      where profile.user_id = actor and profile.active
        and profile.role in ('owner','foreman','technical_director','commercial_director','brigadier','worker','accountant')) then
    raise insufficient_privilege using message = 'An active internal project participant must submit a service request';
  end if;
  if p_request_id is null or clean_title is null or char_length(clean_title) not between 3 and 150
    or clean_description is null or char_length(clean_description) not between 1 and 4000 then
    raise invalid_parameter_value using message = 'Provide a request ID, a title and a description of the urgent service issue';
  end if;
  if not exists (select 1 from public.sbuild_service_projects service where service.project_id = p_project_id) then
    raise check_violation using message = 'Enable service for this project before submitting urgent requests';
  end if;
  payload := jsonb_build_array(p_project_id,clean_title,clean_description);

  insert into public.sbuild_issues(id,project_id,title,description,category,priority,status,reported_by,assigned_to)
    values (p_request_id,p_project_id,clean_title,clean_description,'problem','urgent','open',actor,null)
    on conflict (id) do nothing;
  if found then
    insert into sbuild_private.urgent_service_request_intake(issue_id,actor_id,source_payload)
      values (p_request_id,actor,payload);
  elsif not exists (select 1 from sbuild_private.urgent_service_request_intake intake
    where intake.issue_id = p_request_id and intake.actor_id = actor and intake.source_payload = payload) then
    raise unique_violation using message = 'This request ID is already used by a different intake';
  end if;
  return p_request_id;
end;
$$;
revoke execute on function public.sbuild_submit_urgent_service_request(uuid,uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.sbuild_submit_urgent_service_request(uuid,uuid,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
