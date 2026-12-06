-- Deploy the replacement browser reads before staging these restricted column privileges.
begin;

create function sbuild_private.owner_work_report_rates(p_project_id uuid,p_start date,p_end date,
  p_report_ids uuid[],p_final_only boolean,p_after_id uuid)
returns table (id uuid,project_id uuid,zone_id uuid,worker_id uuid,description text,quantity numeric,
  unit text,status text,work_date date,worker_rate numeric,client_rate numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.sbuild_profiles profile
    where profile.user_id = (select auth.uid()) and profile.active and profile.role = 'owner'
  ) or (p_project_id is not null and sbuild_private.can_access_project(p_project_id) is distinct from true) then
    raise insufficient_privilege using message = 'An active director with access to the report project is required';
  end if;
  if p_final_only is null or cardinality(p_report_ids) > 50
    or (p_start is not null and not isfinite(p_start)) or (p_end is not null and not isfinite(p_end))
    or p_end < p_start then
    raise invalid_parameter_value using message = 'Enter a valid report filter';
  end if;
  return query
  select r.id,r.project_id,r.zone_id,r.worker_id,r.description::text,r.quantity::numeric,
    r.unit::text,r.status::text,r.work_date,r.worker_rate::numeric,r.client_rate::numeric
  from public.sbuild_work_reports r
  where (p_project_id is null or r.project_id = p_project_id)
    and (p_start is null or r.work_date >= p_start)
    and (p_end is null or r.work_date <= p_end)
    and (p_report_ids is null or r.id = any(p_report_ids))
    and (not p_final_only or r.status = 'owner_approved')
    and (p_after_id is null or r.id > p_after_id)
    and sbuild_private.can_access_project(r.project_id)
  order by r.id limit 200;
end;
$$;

create function public.sbuild_owner_work_report_rates(p_project_id uuid default null,p_start date default null,
  p_end date default null,p_report_ids uuid[] default null,p_final_only boolean default true,p_after_id uuid default null)
returns table (id uuid,project_id uuid,zone_id uuid,worker_id uuid,description text,quantity numeric,
  unit text,status text,work_date date,worker_rate numeric,client_rate numeric)
language sql stable security invoker set search_path = ''
as $$
  select * from sbuild_private.owner_work_report_rates(p_project_id,p_start,p_end,p_report_ids,p_final_only,p_after_id)
$$;
revoke execute on function sbuild_private.owner_work_report_rates(uuid,date,date,uuid[],boolean,uuid),
  public.sbuild_owner_work_report_rates(uuid,date,date,uuid[],boolean,uuid) from public,anon;
grant execute on function sbuild_private.owner_work_report_rates(uuid,date,date,uuid[],boolean,uuid),
  public.sbuild_owner_work_report_rates(uuid,date,date,uuid[],boolean,uuid) to authenticated;

do $$
declare
  reader text;
  ordinary_columns text;
begin
  for reader in select unnest(array['authenticated','anon']) loop
    -- Snapshot effective permissions before replacing a broad grant. Never add new readable columns.
    select string_agg(format('%I',column_info.attname),',' order by column_info.attnum) into ordinary_columns
    from pg_attribute column_info where column_info.attrelid = 'public.sbuild_work_reports'::regclass
      and column_info.attnum > 0 and not column_info.attisdropped and column_info.attname <> 'client_rate'
      and has_column_privilege(reader,column_info.attrelid,column_info.attnum,'SELECT');
    execute format('revoke select on public.sbuild_work_reports from %I',reader);
    execute format('revoke select (client_rate) on public.sbuild_work_reports from %I',reader);
    if ordinary_columns is not null then
      execute format('grant select (%s) on public.sbuild_work_reports to %I',ordinary_columns,reader);
    end if;
    if has_column_privilege(reader,'public.sbuild_work_reports','client_rate','SELECT') then
      raise insufficient_privilege using message = 'Remove inherited client-rate grants before applying this migration';
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke execute on function sbuild_private.owner_work_report_rates(uuid,date,date,uuid[],boolean,uuid),
      public.sbuild_owner_work_report_rates(uuid,date,date,uuid[],boolean,uuid) from service_role;
  end if;
end
$$;

notify pgrst, 'reload schema';
commit;
