-- Internal evidence facts only. No provider calls, report mutation or authorization effect.
begin;
create function public.sbuild_report_evidence_preflight(p_project_id uuid,p_report_id uuid)
returns table(has_linked_checklist boolean,linked_checklists_approved boolean,
 has_registered_work_photo boolean,has_unresolved_linked_defect boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.can_access_project(p_project_id) is distinct from true
   or sbuild_private.can_read_report_quality(p_project_id,p_report_id) is distinct from true
   or not exists(select 1 from public.sbuild_work_reports r where r.id=p_report_id and r.project_id=p_project_id)
 then raise insufficient_privilege using message='The report evidence preflight is unavailable'; end if;
 return query select
  checklist.item_count>0,checklist.item_count>0 and checklist.all_approved,
  exists(select 1 from public.sbuild_work_photos photo where photo.project_id=p_project_id and photo.report_id=p_report_id
    and nullif(btrim(photo.storage_path),'') is not null),
  exists(select 1 from public.sbuild_quality_defects defect where defect.project_id=p_project_id and defect.report_id=p_report_id
    and defect.status<>'accepted')
 from (select count(*) as item_count,coalesce(bool_and(c.status='approved'),false) as all_approved
       from public.sbuild_quality_checklists c where c.project_id=p_project_id and c.report_id=p_report_id) checklist;
end;
$$;
revoke execute on function public.sbuild_report_evidence_preflight(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_report_evidence_preflight(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
