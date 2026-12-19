begin;

create function sbuild_private.brigade_finance(pid uuid,first_week date,last_week date)
returns table (
  team_id uuid, team_name text, week_start date, approved_kopecks numeric, pending_kopecks numeric,
  allocations jsonb, production_totals jsonb, production_allocations jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(sbuild_private.is_owner(),false)
      or not coalesce(sbuild_private.can_access_project(pid),false)
      or not exists (select 1 from public.sbuild_projects project where project.id = pid) then
    raise insufficient_privilege using message = 'An active owner and an accessible project are required';
  end if;
  if first_week is null or last_week is null or not isfinite(first_week) or not isfinite(last_week)
      or last_week < first_week or extract(isodow from first_week) <> 1 or extract(isodow from last_week) <> 1 then
    raise invalid_parameter_value using message = 'Select an inclusive range of Monday week starts';
  end if;
  return query
  select team.id, team.name, split.week_start,
    case when split.approved_by is not null then split.pool_amount * 100 end,
    case when split.approved_by is null then split.pool_amount * 100 end,
    split.allocations, detail.production_totals, detail.production_allocations
  from public.sbuild_brigade_teams team
  join public.sbuild_brigade_splits split on split.team_id = team.id
  left join sbuild_private.brigade_percentage_details detail
    on detail.team_id = split.team_id and detail.week_start = split.week_start
  where team.project_id = pid and split.week_start between first_week and last_week
  order by split.week_start,team.name,team.id;
end
$$;

create function public.sbuild_brigade_finance(p_project_id uuid,p_first_week date,p_last_week date)
returns table (
  team_id uuid, team_name text, week_start date, approved_kopecks numeric, pending_kopecks numeric,
  allocations jsonb, production_totals jsonb, production_allocations jsonb
)
language sql stable security invoker set search_path = '' as $$
  select * from sbuild_private.brigade_finance(p_project_id,p_first_week,p_last_week)
$$;
revoke execute on function sbuild_private.brigade_finance(uuid,date,date),
  public.sbuild_brigade_finance(uuid,date,date) from public,anon;
grant execute on function sbuild_private.brigade_finance(uuid,date,date),
  public.sbuild_brigade_finance(uuid,date,date) to authenticated;

notify pgrst,'reload schema';
commit;
