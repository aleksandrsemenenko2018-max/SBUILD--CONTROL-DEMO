-- Apply after customer_snapshot_access.sql. The snapshot itself remains untouched.
begin;
create table sbuild_private.customer_volume_rechecks (
  project_id uuid not null,
  week_start date not null,
  customer_id uuid not null references public.sbuild_profiles(user_id),
  group_number integer not null check (group_number > 0),
  line_number integer not null check (line_number > 0),
  source_line jsonb not null,
  requested_at timestamptz not null default statement_timestamp(),
  primary key (project_id,week_start,customer_id,group_number,line_number),
  foreign key (project_id,week_start,customer_id)
    references sbuild_private.customer_snapshot_access(project_id,week_start,customer_id)
);
alter table sbuild_private.customer_volume_rechecks enable row level security;
revoke all on sbuild_private.customer_volume_rechecks from public,anon,authenticated,service_role;

create function public.sbuild_request_customer_volume_recheck(
  p_project_id uuid,p_week_start date,p_group_number integer,p_line_number integer
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  source jsonb;
begin
  if actor is null then raise insufficient_privilege; end if;
  if p_group_number is null or p_group_number < 1 or p_line_number is null or p_line_number < 1 then
    raise invalid_parameter_value using message = 'Select a report row';
  end if;
  perform 1 from sbuild_private.customer_snapshot_access a
    where a.project_id = p_project_id and a.week_start = p_week_start and a.customer_id = actor and a.allowed for share;
  if not found then raise insufficient_privilege; end if;
  select ((snapshot.report->'groups'->(p_group_number-1))->1)->(p_line_number-1) into source
  from public.sbuild_customer_report_snapshots(p_project_id) snapshot where snapshot.week_start = p_week_start;
  if not found then raise insufficient_privilege; end if;
  if jsonb_typeof(source) is distinct from 'object' or nullif(btrim(source->>'quantity'),'') is null
    or nullif(btrim(source->>'unit'),'') is null then
    raise invalid_parameter_value using message = 'Select a report row with a recorded volume and unit';
  end if;
  insert into sbuild_private.customer_volume_rechecks
    (project_id,week_start,customer_id,group_number,line_number,source_line)
  values (p_project_id,p_week_start,actor,p_group_number,p_line_number,source - 'subtotal')
    on conflict do nothing;
  return true;
end;
$$;

create function public.sbuild_customer_volume_rechecks(p_project_id uuid)
returns table(week_start date,group_number integer,line_number integer,source_line jsonb,requested_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.week_start,r.group_number,r.line_number,r.source_line,r.requested_at
  from sbuild_private.customer_volume_rechecks r
  where r.project_id = p_project_id and (select auth.uid()) is not null
    and sbuild_private.is_owner() is true and sbuild_private.can_access_project(p_project_id) is true
  order by r.requested_at desc,r.week_start,r.group_number,r.line_number
$$;

revoke execute on function public.sbuild_request_customer_volume_recheck(uuid,date,integer,integer),
  public.sbuild_customer_volume_rechecks(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_request_customer_volume_recheck(uuid,date,integer,integer),
  public.sbuild_customer_volume_rechecks(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
