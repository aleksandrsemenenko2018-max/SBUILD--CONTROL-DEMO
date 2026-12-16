-- Owner read-only context for a separately approved quantity correction.
begin;
create function public.sbuild_owner_quantity_correction_impact(p_project_id uuid,p_correction_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 operation_period_start date;
 operation_period_end date;
 original public.sbuild_work_reports%rowtype;
 monday date;
 legacy_snapshot boolean;
 paid_week boolean;
begin
 if auth.uid() is null or sbuild_private.is_owner() is distinct from true
  or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 select report.* into original
 from public.sbuild_work_report_quantity_corrections c
 join public.sbuild_work_report_quantity_reviews decision on decision.correction_id=c.id
 join public.sbuild_work_reports report on report.id=c.report_id and report.project_id=c.project_id
 where c.id=p_correction_id and c.project_id=p_project_id and decision.outcome='accepted';
 if not found then raise insufficient_privilege; end if;
 monday:=date_trunc('week',original.work_date::timestamp)::date;

 select p.period_start,p.period_end into operation_period_start,operation_period_end
 from sbuild_private.client_operation_components component
 join sbuild_private.client_operation_publications p on p.operation_id=component.operation_id
 join sbuild_private.client_operations o on o.id=p.operation_id and o.project_id=p_project_id
 where component.report_id=original.id;

 select exists(select 1 from public.sbuild_client_report_snapshots s
  where s.project_id=p_project_id and s.week_start=monday) into legacy_snapshot;
 select exists(select 1 from public.sbuild_weekly_payouts w
  where w.project_id=p_project_id and w.week_start=monday and w.worker_id=original.worker_id and w.status='paid') into paid_week;
 return jsonb_build_object('report_week',monday,'publication_start',operation_period_start,
 'publication_end',operation_period_end,'same_week_snapshot',legacy_snapshot,'same_week_payout',paid_week);
end;
$$;
revoke all on function public.sbuild_owner_quantity_correction_impact(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_owner_quantity_correction_impact(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
