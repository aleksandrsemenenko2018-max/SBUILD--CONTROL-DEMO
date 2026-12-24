-- Opt-in identity for owner-issued reports. No historical backfill or money changes.
begin;
create table sbuild_private.client_report_issues (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  period_start date not null,
  period_end date not null,
  operation_id uuid not null,
  predecessor_id uuid,
  issued_by uuid not null references public.sbuild_profiles(user_id),
  issued_at timestamptz not null default statement_timestamp(),
  unique (project_id,id),
  unique (project_id,operation_id),
  unique (project_id,period_start,period_end),
  foreign key (project_id,period_start,period_end)
    references sbuild_private.client_operation_period_headings(project_id,period_start,period_end),
  foreign key (project_id,predecessor_id)
    references sbuild_private.client_report_issues(project_id,id),
  check (id is distinct from predecessor_id)
);
create table sbuild_private.client_report_issue_cancellations (
  project_id uuid not null,
  report_id uuid not null,
  cancelled_by uuid not null references public.sbuild_profiles(user_id),
  cancelled_at timestamptz not null default statement_timestamp(),
  primary key (project_id,report_id),
  foreign key (project_id,report_id) references sbuild_private.client_report_issues(project_id,id)
);
alter table sbuild_private.client_report_issues enable row level security;
alter table sbuild_private.client_report_issue_cancellations enable row level security;
revoke all on sbuild_private.client_report_issues, sbuild_private.client_report_issue_cancellations
  from public,anon,authenticated,service_role;

create function sbuild_private.reject_client_report_identity_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise check_violation using message = 'Issued report identity history is append-only';
end
$$;
revoke all on function sbuild_private.reject_client_report_identity_change() from public,anon,authenticated,service_role;
create trigger immutable_client_report_issues before update or delete on sbuild_private.client_report_issues
  for each row execute function sbuild_private.reject_client_report_identity_change();
create trigger immutable_client_report_cancellations before update or delete on sbuild_private.client_report_issue_cancellations
  for each row execute function sbuild_private.reject_client_report_identity_change();

create function sbuild_private.sbuild_issue_client_report_identity(
  p_project_id uuid,p_start date,p_end date,p_operation_id uuid,p_predecessor_id uuid,p_confirm_none boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  saved sbuild_private.client_report_issues%rowtype;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can issue a report identity';
  end if;
  if p_operation_id is null or p_confirm_none is distinct from (p_predecessor_id is null) then
    raise check_violation using message = 'Choose an exact prior report or explicitly confirm none';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-report-identity:' || p_project_id::text,0));
  select * into saved from sbuild_private.client_report_issues i
  where i.project_id = p_project_id and i.operation_id = p_operation_id;
  if found then
    if (saved.period_start,saved.period_end,saved.predecessor_id) is distinct from
       (p_start,p_end,p_predecessor_id) then
      raise unique_violation using message = 'Report issue operation cannot be reused with different inputs';
    end if;
    return saved.id;
  end if;
  if not exists (
    select 1 from sbuild_private.client_operation_period_headings h
    where (h.project_id,h.period_start,h.period_end) = (p_project_id,p_start,p_end)
  ) then
    raise check_violation using message = 'An exact published report heading is required';
  end if;
  if p_predecessor_id is not null and not exists (
    select 1 from sbuild_private.client_report_issues i
    where i.project_id = p_project_id and i.id = p_predecessor_id
      and not exists (
        select 1 from sbuild_private.client_report_issue_cancellations c
        where (c.project_id,c.report_id) = (i.project_id,i.id)
      )
  ) then
    raise check_violation using message = 'The selected predecessor is not an available issued report of this project';
  end if;
  insert into sbuild_private.client_report_issues
    (project_id,period_start,period_end,operation_id,predecessor_id,issued_by)
  values (p_project_id,p_start,p_end,p_operation_id,p_predecessor_id,actor)
  returning id into saved.id;
  return saved.id;
end
$$;

create function sbuild_private.sbuild_cancel_client_report_identity(p_project_id uuid,p_report_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can cancel a report identity';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-report-identity:' || p_project_id::text,0));
  if not exists (select 1 from sbuild_private.client_report_issues i
    where (i.project_id,i.id) = (p_project_id,p_report_id)) then
    raise check_violation using message = 'Report identity is unavailable';
  end if;
  insert into sbuild_private.client_report_issue_cancellations(project_id,report_id,cancelled_by)
  values (p_project_id,p_report_id,actor) on conflict (project_id,report_id) do nothing;
  return p_report_id;
end
$$;

create function sbuild_private.sbuild_client_report_predecessor(p_project_id uuid,p_report_id uuid)
returns table(project_id uuid,report_id uuid,status text,predecessor_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can read report identity metadata';
  end if;
  return query select p_project_id,p_report_id,
    case when i.id is null or own_cancel.report_id is not null or prior_cancel.report_id is not null
      then 'unavailable' when i.predecessor_id is null then 'confirmed-none' else 'confirmed-reference' end,
    case when own_cancel.report_id is null and prior_cancel.report_id is null then i.predecessor_id else null end
  from (select 1) anchor
  left join sbuild_private.client_report_issues i on (i.project_id,i.id) = (p_project_id,p_report_id)
  left join sbuild_private.client_report_issue_cancellations own_cancel
    on (own_cancel.project_id,own_cancel.report_id) = (i.project_id,i.id)
  left join sbuild_private.client_report_issue_cancellations prior_cancel
    on (prior_cancel.project_id,prior_cancel.report_id) = (i.project_id,i.predecessor_id);
end
$$;
-- PostgREST exposes public invoker wrappers, not private definer implementations.
create function public.sbuild_issue_client_report_identity(
  p_project_id uuid,p_start date,p_end date,p_operation_id uuid,p_predecessor_id uuid,p_confirm_none boolean
)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.sbuild_issue_client_report_identity($1,$2,$3,$4,$5,$6)
$$;
create function public.sbuild_cancel_client_report_identity(p_project_id uuid,p_report_id uuid)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.sbuild_cancel_client_report_identity($1,$2)
$$;
create function public.sbuild_client_report_predecessor(p_project_id uuid,p_report_id uuid)
returns table(project_id uuid,report_id uuid,status text,predecessor_id uuid)
language sql stable security invoker set search_path = '' as $$
  select * from sbuild_private.sbuild_client_report_predecessor($1,$2)
$$;
revoke all on function sbuild_private.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean),
  sbuild_private.sbuild_cancel_client_report_identity(uuid,uuid),
  sbuild_private.sbuild_client_report_predecessor(uuid,uuid),
  public.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean),
  public.sbuild_cancel_client_report_identity(uuid,uuid),
  public.sbuild_client_report_predecessor(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function sbuild_private.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean),
  sbuild_private.sbuild_cancel_client_report_identity(uuid,uuid),
  sbuild_private.sbuild_client_report_predecessor(uuid,uuid),
  public.sbuild_issue_client_report_identity(uuid,date,date,uuid,uuid,boolean),
  public.sbuild_cancel_client_report_identity(uuid,uuid),
  public.sbuild_client_report_predecessor(uuid,uuid)
  to authenticated;
notify pgrst,'reload schema';
commit;
