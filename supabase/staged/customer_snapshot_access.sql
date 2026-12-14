-- Apply after client_report_snapshots.sql. Nothing is published when this migration runs.
begin;
create table sbuild_private.customer_snapshot_access (
  project_id uuid not null,
  week_start date not null,
  customer_id uuid not null references public.sbuild_profiles(user_id),
  allowed boolean not null,
  decided_by uuid not null references public.sbuild_profiles(user_id),
  decided_at timestamptz not null default statement_timestamp(),
  primary key (project_id,week_start,customer_id),
  foreign key (project_id,week_start) references public.sbuild_client_report_snapshots(project_id,week_start)
);
alter table sbuild_private.customer_snapshot_access enable row level security;
revoke all on sbuild_private.customer_snapshot_access from public,anon,authenticated,service_role;

create function public.sbuild_set_customer_snapshot_access(
  p_project_id uuid,p_week_start date,p_customer_id uuid,p_allowed boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  if p_allowed and not exists (
    select 1 from public.sbuild_profiles p join public.sbuild_project_members m on m.user_id = p.user_id
      where p.user_id = p_customer_id and p.active and p.role = 'client' and m.project_id = p_project_id
  ) then raise check_violation using message = 'Select an active client member of this project'; end if;
  insert into sbuild_private.customer_snapshot_access as access
    (project_id,week_start,customer_id,allowed,decided_by)
  values (p_project_id,p_week_start,p_customer_id,p_allowed,actor)
  on conflict (project_id,week_start,customer_id) do update
    set allowed = excluded.allowed, decided_by = excluded.decided_by, decided_at = statement_timestamp()
    where access.allowed is distinct from excluded.allowed;
end;
$$;

create function public.sbuild_customer_report_snapshots(p_project_id uuid)
returns table(week_start date, report jsonb)
language sql stable security definer set search_path = '' as $$
  select snapshot.week_start, jsonb_build_object(
    'project', snapshot.report->>'project',
    'period',jsonb_build_object('start',snapshot.week_start,'end',snapshot.week_start+6),
    'groups',coalesce((
      select jsonb_agg(jsonb_build_array(grp.value->>0,coalesce((
        select jsonb_agg(jsonb_build_object(
          'date',line.value->>'date','description',line.value->>'description',
          'quantity',line.value->>'quantity','unit',line.value->>'unit',
          'subtotal',case when jsonb_typeof(line.value->'subtotal') = 'number' then line.value->'subtotal' end
        ) order by line.position)
        from jsonb_array_elements(case when jsonb_typeof(grp.value->1) = 'array'
          then grp.value->1 else '[]'::jsonb end) with ordinality line(value,position)
      ),'[]'::jsonb)) order by grp.position)
      from jsonb_array_elements(case when jsonb_typeof(snapshot.report->'groups') = 'array'
        then snapshot.report->'groups' else '[]'::jsonb end) with ordinality grp(value,position)
      where jsonb_typeof(grp.value->0) = 'string'
    ),'[]'::jsonb)
  )
  from sbuild_private.customer_snapshot_access access
  join public.sbuild_client_report_snapshots snapshot using(project_id,week_start)
  join public.sbuild_profiles client on client.user_id = access.customer_id and client.active and client.role = 'client'
  join public.sbuild_project_members member on member.project_id = access.project_id and member.user_id = client.user_id
  where access.project_id = p_project_id and access.allowed and client.user_id = (select auth.uid())
    and sbuild_private.can_access_project(p_project_id) is true
  order by snapshot.week_start desc
$$;
revoke execute on function public.sbuild_set_customer_snapshot_access(uuid,date,uuid,boolean),
  public.sbuild_customer_report_snapshots(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_set_customer_snapshot_access(uuid,date,uuid,boolean),
  public.sbuild_customer_report_snapshots(uuid) to authenticated;
create function public.sbuild_customer_visible_projects()
returns table(project_id uuid,name text)
language sql stable security definer set search_path = '' as $$
  select distinct project.id,project.name::text
  from sbuild_private.customer_snapshot_access access
  join public.sbuild_profiles client on client.user_id = access.customer_id and client.active and client.role = 'client'
  join public.sbuild_project_members member on member.project_id = access.project_id and member.user_id = client.user_id
  join public.sbuild_projects project on project.id = access.project_id
  where access.allowed and client.user_id = (select auth.uid())
    and sbuild_private.can_access_project(project.id) is true
  order by project.name::text,project.id
$$;
revoke execute on function public.sbuild_customer_visible_projects() from public,anon,authenticated,service_role;
grant execute on function public.sbuild_customer_visible_projects() to authenticated;
create function public.sbuild_customer_snapshot_candidates(p_project_id uuid,p_week_start date)
returns table(customer_id uuid,name text,allowed boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if sbuild_private.is_owner() is distinct from true or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege;
  end if;
  if not exists (select 1 from public.sbuild_client_report_snapshots snapshot
    where snapshot.project_id = p_project_id and snapshot.week_start = p_week_start) then
    raise no_data_found using message = 'This week has no stored customer snapshot';
  end if;
  return query select profile.user_id,profile.full_name::text,coalesce(access.allowed,false)
    from public.sbuild_project_members member
    join public.sbuild_profiles profile on profile.user_id = member.user_id and profile.role = 'client' and profile.active
    left join sbuild_private.customer_snapshot_access access on access.project_id = member.project_id
      and access.week_start = p_week_start and access.customer_id = profile.user_id
    where member.project_id = p_project_id
    order by profile.full_name,profile.user_id;
end;
$$;
revoke execute on function public.sbuild_customer_snapshot_candidates(uuid,date) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_customer_snapshot_candidates(uuid,date) to authenticated;
notify pgrst, 'reload schema';
commit;
