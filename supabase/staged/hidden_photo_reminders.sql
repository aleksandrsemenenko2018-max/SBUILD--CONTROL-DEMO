-- Apply after private work photo evidence and photo requirements.
begin;
create function public.sbuild_my_hidden_photo_reminders(p_project_id uuid)
returns table(report_id uuid,reminder_code text,message text)
language sql stable security definer set search_path = '' as $$
  select report.id,'hidden_photo_required'::text,
    'Додайте обов’язкове фото прихованих робіт перед закриттям.'::text
  from public.sbuild_work_reports report
  join public.sbuild_work_photo_requirements requirement on requirement.report_id=report.id and requirement.hidden_work
  where report.project_id=p_project_id and report.worker_id=(select auth.uid())
    and report.status in ('draft','submitted','foreman_approved','returned')
    and sbuild_private.can_access_work_photo(report.project_id,report.id,true) is true
    and not exists (select 1 from public.sbuild_work_photos photo
      where photo.project_id=report.project_id and photo.report_id=report.id and photo.stage='hidden_before_close')
  order by report.id
$$;
revoke execute on function public.sbuild_my_hidden_photo_reminders(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_my_hidden_photo_reminders(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
