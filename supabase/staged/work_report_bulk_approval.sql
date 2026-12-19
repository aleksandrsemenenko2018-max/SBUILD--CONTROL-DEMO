-- Batch final review delegates each row to the existing authorization and evidence gates.
begin;

create function public.sbuild_finalize_work_reports(p_project_id uuid,p_report_ids uuid[])
returns table (report_id uuid,outcome text)
language plpgsql security invoker set search_path = '' as $$
declare
  candidate uuid;
begin
  if (select auth.uid()) is null or p_project_id is null
    or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'This project is unavailable for report approval';
  end if;
  if p_report_ids is null or cardinality(p_report_ids) not between 1 and 25
    or array_ndims(p_report_ids) is distinct from 1
    or (select count(distinct item.id) from unnest(p_report_ids) item(id)) <> cardinality(p_report_ids) then
    raise invalid_parameter_value using message = 'Select between 1 and 25 distinct work reports';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sbuild:bulk-final-approval:' || p_project_id,0));
  for candidate in select item.id from unnest(p_report_ids) item(id) order by item.id loop
    report_id := candidate;
    if not exists (select 1 from public.sbuild_work_reports report
      where report.id = candidate and report.project_id = p_project_id) then
      outcome := 'not_eligible';
    else
      begin
        if public.sbuild_finalize_work_report(candidate) is distinct from true then
          outcome := 'not_eligible';
        else
          outcome := 'approved';
        end if;
      exception
        when insufficient_privilege then outcome := 'not_eligible';
        when check_violation then outcome := 'blocked';
      end;
    end if;
    return next;
  end loop;
end;
$$;

revoke execute on function public.sbuild_finalize_work_reports(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.sbuild_finalize_work_reports(uuid,uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
