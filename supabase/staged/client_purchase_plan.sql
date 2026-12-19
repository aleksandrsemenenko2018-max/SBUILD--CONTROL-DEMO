-- Apply after client_operation_project_scope.sql. The owner lists only customer-facing
-- information. These planning rows have no connection to billable charges or ledgers.
begin;

create table sbuild_private.client_purchase_plans (
  project_id uuid not null references public.sbuild_projects(id),
  period_start date not null check (isfinite(period_start)),
  period_end date not null check (isfinite(period_end) and period_end >= period_start),
  items jsonb not null,
  approved_by uuid not null references public.sbuild_profiles(user_id),
  approved_at timestamptz not null default statement_timestamp(),
  primary key (project_id, period_start, period_end)
);
alter table sbuild_private.client_purchase_plans enable row level security;
revoke all on sbuild_private.client_purchase_plans from public, anon, authenticated, service_role;

create function public.sbuild_publish_client_purchase_plan(project uuid,start_day date,end_day date,p_items jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  normalized jsonb := '[]'::jsonb;
  description text;
  unit text;
  quantity text;
  planned_on text;
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An active project owner must publish planned purchases';
  end if;
  if start_day is null or end_day is null or not isfinite(start_day) or not isfinite(end_day)
    or end_day < start_day or jsonb_typeof(p_items) is distinct from 'array' then
    raise invalid_parameter_value using message = 'A finite report period and explicit planned purchases are required';
  end if;
  if jsonb_array_length(p_items) not between 1 and 25 or octet_length(p_items::text) > 32000 then
    raise invalid_parameter_value using message = 'Provide one to twenty-five planned purchases';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) is distinct from 'object'
      or item - array['description','quantity','unit','planned_on'] <> '{}'::jsonb
      or jsonb_typeof(item->'description') is distinct from 'string'
      or jsonb_typeof(item->'unit') is distinct from 'string'
      or coalesce(jsonb_typeof(item->'quantity'),'') not in ('number','string')
      or coalesce(jsonb_typeof(item->'planned_on'),'null') not in ('null','string') then
      raise invalid_parameter_value using message = 'Planned purchases accept only customer-facing item fields';
    end if;
    description := btrim(item->>'description');
    unit := btrim(item->>'unit');
    quantity := item->>'quantity';
    planned_on := item->>'planned_on';
    if length(description) not between 1 and 160 or length(unit) not between 1 and 24
      or quantity !~ '^[0-9]{1,9}([.][0-9]{1,6})?$'
      or (planned_on is not null and planned_on !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
      raise invalid_parameter_value using message = 'Provide an item description, positive quantity and unit';
    end if;
    if quantity::numeric <= 0 or (planned_on is not null and to_char(planned_on::date,'YYYY-MM-DD') <> planned_on) then
      raise invalid_parameter_value using message = 'Provide a positive quantity and a valid planned date';
    end if;
    normalized := normalized || jsonb_build_array(jsonb_build_object('description',description,'unit',unit,
      'quantity',trim_scale(quantity::numeric)::text,'planned_on',planned_on));
  end loop;

  insert into sbuild_private.client_purchase_plans(project_id,period_start,period_end,items,approved_by)
  values (project,start_day,end_day,normalized,(select auth.uid()))
  on conflict (project_id,period_start,period_end) do nothing;
  if not exists (select 1 from sbuild_private.client_purchase_plans plan
    where plan.project_id = project and plan.period_start = start_day and plan.period_end = end_day
      and plan.items = normalized) then
    raise check_violation using message = 'The planned purchases already published for this period are immutable';
  end if;
  return true;
end;
$$;

create function public.sbuild_client_purchase_plan(project uuid,start_day date,end_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An active project owner must read planned purchases';
  end if;
  return coalesce((select plan.items from sbuild_private.client_purchase_plans plan
    where plan.project_id = project and plan.period_start = start_day and plan.period_end = end_day),'[]'::jsonb);
end;
$$;
revoke execute on function public.sbuild_publish_client_purchase_plan(uuid,date,date,jsonb),
  public.sbuild_client_purchase_plan(uuid,date,date) from public, anon, authenticated, service_role;
grant execute on function public.sbuild_publish_client_purchase_plan(uuid,date,date,jsonb),
  public.sbuild_client_purchase_plan(uuid,date,date) to authenticated;

notify pgrst, 'reload schema';
commit;
