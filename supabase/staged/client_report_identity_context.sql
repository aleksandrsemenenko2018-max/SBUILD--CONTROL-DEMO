-- Read-only owner selection context layered after client_report_predecessor.sql.
begin;
create function sbuild_private.client_report_identity_context(p_project_id uuid,p_start date,p_end date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('projectId',p_project_id,'start',p_start,'end',p_end,'status','unavailable');
  active_ids uuid[];
  has_issues boolean;
  current_id uuid;
  choice jsonb;
  candidates jsonb;
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner can read report identity context';
  end if;
  if p_project_id is null or p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
      or p_start > p_end or not exists (
    select 1 from sbuild_private.client_operation_period_headings h
    where (h.project_id,h.period_start,h.period_end) = (p_project_id,p_start,p_end)
  ) then return result;
  end if;

  select array_agg(i.id) filter (where c.report_id is null),count(*) > 0
  into active_ids,has_issues
  from sbuild_private.client_report_issues i
  left join sbuild_private.client_report_issue_cancellations c
    on (c.project_id,c.report_id) = (i.project_id,i.id)
  where (i.project_id,i.period_start,i.period_end) = (p_project_id,p_start,p_end);

  -- Count exact active identities rather than taking a date/order-based winner.
  case coalesce(cardinality(active_ids),0)
    when 0 then
      if has_issues then return result || jsonb_build_object('status','cancelled'); end if;
    when 1 then
      current_id := active_ids[1];
      select jsonb_build_object('status',p.status,'reportId',p.predecessor_id) into choice
      from sbuild_private.sbuild_client_report_predecessor(p_project_id,current_id) p;
      return result || jsonb_build_object('status','issued','reportId',current_id,'predecessor',choice);
    else
      return result;
  end case;

  with eligible as (
    select i.id,i.period_start,i.period_end,i.issued_at,
      count(*) over (partition by i.period_start,i.period_end) as active_count
    from sbuild_private.client_report_issues i
    where i.project_id = p_project_id and not exists (
      select 1 from sbuild_private.client_report_issue_cancellations c
      where (c.project_id,c.report_id) = (i.project_id,i.id)
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object('reportId',id,'start',period_start,'end',period_end,
    'issuedAt',issued_at) order by issued_at desc,id),'[]'::jsonb) into candidates
  from eligible where active_count = 1;
  return result || jsonb_build_object('status','not-issued','candidates',candidates);
end
$$;
create function public.sbuild_client_report_identity_context(p_project_id uuid,p_start date,p_end date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select sbuild_private.client_report_identity_context($1,$2,$3)
$$;
revoke all on function sbuild_private.client_report_identity_context(uuid,date,date),
  public.sbuild_client_report_identity_context(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function sbuild_private.client_report_identity_context(uuid,date,date),
  public.sbuild_client_report_identity_context(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
commit;
