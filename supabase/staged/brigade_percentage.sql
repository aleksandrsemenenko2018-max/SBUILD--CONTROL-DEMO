begin;

create table sbuild_private.brigade_percentage_details (
  team_id uuid not null,
  week_start date not null,
  basis_points jsonb not null,
  production_totals jsonb not null,
  production_allocations jsonb not null,
  primary key (team_id,week_start),
  foreign key (team_id,week_start) references public.sbuild_brigade_splits(team_id,week_start) on delete cascade
);
alter table sbuild_private.brigade_percentage_details enable row level security;
revoke all on sbuild_private.brigade_percentage_details from public,anon,authenticated;

create function sbuild_private.clear_brigade_percentage()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from sbuild_private.brigade_percentage_details
  where team_id = new.team_id and week_start = new.week_start;
  return new;
end
$$;
revoke execute on function sbuild_private.clear_brigade_percentage() from public,anon,authenticated;
create trigger clear_brigade_percentage after update on public.sbuild_brigade_splits
  for each row execute function sbuild_private.clear_brigade_percentage();

create function sbuild_private.brigade_production(pid uuid, lead uuid, start_day date)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('unit', totals.unit, 'quantity', totals.quantity)
    order by totals.unit), '[]'::jsonb)
  from (
    select report.unit, sum(report.quantity) quantity from public.sbuild_work_reports report
    where report.project_id = pid and report.worker_id = lead and report.status = 'owner_approved'
      and report.work_date >= start_day and report.work_date < start_day + 7
    group by report.unit
  ) totals
$$;
revoke execute on function sbuild_private.brigade_production(uuid,uuid,date) from public,anon,authenticated;

create function sbuild_private.save_brigade_percentage(tid uuid, start_day date, fractions jsonb, approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  team public.sbuild_brigade_teams%rowtype;
  cents numeric;
  money jsonb;
  totals jsonb;
  volumes jsonb;
begin
  select * into team from public.sbuild_brigade_teams t where t.id = tid
    and sbuild_private.can_access_project(t.project_id)
    and (sbuild_private.is_owner() or (
      not coalesce(approve,true) and t.lead_id = (select auth.uid()) and exists (
        select 1 from public.sbuild_profiles p where p.user_id = t.lead_id and p.active and p.role = 'brigadier'
      )
    ));
  if not found then raise insufficient_privilege using message = 'The brigade is unavailable'; end if;
  if start_day is null or not isfinite(start_day) or extract(isodow from start_day) <> 1
      or start_day + 7 > timezone('Europe/Kyiv',clock_timestamp())::date or approve is null
      or jsonb_typeof(fractions) is distinct from 'object' then
    raise check_violation using message = 'Select a closed week and brigade percentages';
  end if;
  if exists (select 1 from jsonb_each(fractions) f where jsonb_typeof(f.value) <> 'number'
      or f.value::text !~ '^[0-9]{1,5}$' or not exists (
        select 1 from unnest(team.member_ids) member where member::text = f.key
      ))
      or (select count(*) from jsonb_each(fractions)) <> cardinality(team.member_ids) then
    raise check_violation using message = 'Supply integer basis points for every brigade member';
  end if;
  if (select sum(f.value::integer) from jsonb_each_text(fractions) f) <> 10000 then
    raise check_violation using message = 'Brigade percentages must total 10000 basis points';
  end if;

  perform sbuild_private.lock_brigade_pay_week(team.project_id,start_day);
  select earned_amount * 100 into cents
  from sbuild_private.base_work_week_totals(team.project_id,start_day,team.lead_id);
  with parts as (
    select f.key, div(cents * f.value::numeric, 10000) whole,
      mod(cents * f.value::numeric, 10000) remainder
    from jsonb_each_text(fractions) f
  ), ranked as (
    select *, row_number() over (order by remainder desc,key) rank,
      cents - sum(whole) over () remaining
    from parts
  )
  select jsonb_object_agg(key, whole + case when rank <= remaining then 1 else 0 end)
    into money from ranked;
  perform sbuild_private.save_brigade_pay_split(tid,start_day,money,approve);

  totals := sbuild_private.brigade_production(team.project_id,team.lead_id,start_day);
  select jsonb_object_agg(f.key, (
    select coalesce(jsonb_agg(jsonb_build_object('unit',item->'unit',
      'quantity',(item->>'quantity')::numeric * f.value::numeric * 0.0001) order by item->>'unit'),'[]'::jsonb)
    from jsonb_array_elements(totals) item
  )) into volumes from jsonb_each_text(fractions) f;
  insert into sbuild_private.brigade_percentage_details
    (team_id,week_start,basis_points,production_totals,production_allocations)
  values (tid,start_day,fractions,totals,volumes);
end
$$;

create function sbuild_private.brigade_percentage_context(pid uuid, start_day date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(item || jsonb_build_object(
    'percentage_basis_points', details.basis_points,
    'production_totals', coalesce(details.production_totals,
      sbuild_private.brigade_production(pid,(item->>'lead_id')::uuid,start_day)),
    'production_allocations', details.production_allocations
  ) order by ordinality), '[]'::jsonb)
  from jsonb_array_elements(sbuild_private.brigade_pay_context(pid,start_day)) with ordinality context(item,ordinality)
  left join sbuild_private.brigade_percentage_details details
    on details.team_id = (item->>'id')::uuid and details.week_start = start_day
$$;

create or replace function public.sbuild_brigade_pay_context(p_project_id uuid,p_week_start date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select sbuild_private.brigade_percentage_context(p_project_id,p_week_start)
$$;

create function public.sbuild_save_brigade_percentage(p_team_id uuid,p_week_start date,p_basis_points jsonb,p_approve boolean)
returns void language sql security invoker set search_path = '' as $$
  select sbuild_private.save_brigade_percentage(p_team_id,p_week_start,p_basis_points,p_approve)
$$;

create function sbuild_private.my_brigade_percentage(pid uuid,start_day date)
returns table(team_id uuid,name text,basis_points integer,volumes jsonb)
language sql stable security definer set search_path = '' as $$
  select team.id,team.name,(details.basis_points->>actor.id)::integer,details.production_allocations->actor.id
  from public.sbuild_brigade_teams team
  join public.sbuild_brigade_splits split on split.team_id = team.id and split.week_start = start_day
  join sbuild_private.brigade_percentage_details details
    on details.team_id = split.team_id and details.week_start = split.week_start
  cross join lateral (select (select auth.uid())::text id) actor
  where team.project_id = pid and sbuild_private.can_access_project(pid) and split.approved_by is not null
    and details.basis_points ? actor.id
$$;

create function public.sbuild_my_brigade_percentage(p_project_id uuid,p_week_start date)
returns table(team_id uuid,name text,basis_points integer,volumes jsonb)
language sql stable security invoker set search_path = '' as $$
  select * from sbuild_private.my_brigade_percentage(p_project_id,p_week_start)
$$;

revoke execute on function sbuild_private.save_brigade_percentage(uuid,date,jsonb,boolean),
  sbuild_private.brigade_percentage_context(uuid,date),sbuild_private.my_brigade_percentage(uuid,date),
  public.sbuild_save_brigade_percentage(uuid,date,jsonb,boolean),
  public.sbuild_my_brigade_percentage(uuid,date) from public,anon;
grant execute on function sbuild_private.save_brigade_percentage(uuid,date,jsonb,boolean),
  sbuild_private.brigade_percentage_context(uuid,date),sbuild_private.my_brigade_percentage(uuid,date),
  public.sbuild_save_brigade_percentage(uuid,date,jsonb,boolean),
  public.sbuild_my_brigade_percentage(uuid,date) to authenticated;

notify pgrst,'reload schema';
commit;
