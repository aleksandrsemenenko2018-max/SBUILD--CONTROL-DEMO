-- Requires work_photo_evidence.sql, zone_hierarchy.sql and work_assignments.sql.
begin;
create function public.sbuild_private_work_photo_context(p_photo_id uuid)
returns table(photo_id uuid,project_id uuid,report_id uuid,zone_id uuid,room_id uuid,room_name text,
  assignment_id uuid,assignment_title text)
language sql stable security definer set search_path = '' as $$
  with recursive source as (
    select photo.id,photo.project_id,photo.report_id,photo.zone_id,report.worker_id
    from public.sbuild_work_photos photo
    join public.sbuild_work_reports report on report.id=photo.report_id and report.project_id=photo.project_id
    where photo.id=p_photo_id and sbuild_private.can_access_work_photo(photo.project_id,photo.report_id,false) is true
      and exists (select 1 from public.sbuild_profiles p where p.user_id=(select auth.uid()) and p.active
        and p.role in ('owner','foreman','technical_director','commercial_director','brigadier','worker','accountant'))
  ), ancestry(id,name,kind,parent_id,depth,visited) as (
    select zone.id,zone.name,zone.kind,zone.parent_id,0,array[zone.id]
    from source s join public.sbuild_zones zone on zone.id=s.zone_id and zone.project_id=s.project_id
    union all
    select parent.id,parent.name,parent.kind,parent.parent_id,child.depth+1,child.visited||parent.id
    from ancestry child join public.sbuild_zones parent on parent.id=child.parent_id
    join source s on s.project_id=parent.project_id where not parent.id=any(child.visited)
  )
  select s.id,s.project_id,s.report_id,s.zone_id,room.id,room.name::text,task.id,task.title::text
  from source s
  left join lateral (select a.id,a.name from ancestry a where a.kind='room' order by depth limit 1) room on true
  left join public.sbuild_work_assignments task on task.report_id=s.report_id and task.project_id=s.project_id
    and task.zone_id=s.zone_id and task.assigned_to=s.worker_id
$$;
revoke execute on function public.sbuild_private_work_photo_context(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_private_work_photo_context(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
