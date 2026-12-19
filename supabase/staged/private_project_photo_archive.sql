-- Apply after private work-photo evidence. Reads only registered, scoped originals.
begin;
create index private_project_photo_archive_idx
  on public.sbuild_work_photos(project_id,created_at desc,id desc);

create function public.sbuild_private_project_photo_archive(
  p_project_id uuid,p_start date,p_end date,p_limit integer default 30,
  p_before_created_at timestamptz default null,p_before_id uuid default null
) returns table(id uuid,report_id uuid,zone_id uuid,stage text,created_at timestamptz,storage_path text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.can_access_project(p_project_id) is distinct from true
    or not exists (select 1 from public.sbuild_profiles p where p.user_id=(select auth.uid())
      and p.active and p.role in ('owner','foreman','technical_director','commercial_director','brigadier','worker','accountant')) then
    raise insufficient_privilege using message = 'The private photo archive is unavailable';
  end if;
  if p_start is null or p_end is null or p_start < date '0001-01-01' or p_end > date '9999-12-31'
    or p_end < p_start or p_limit is null or p_limit not between 1 and 100
    or (p_before_created_at is null) <> (p_before_id is null)
    or p_before_created_at is not null and not isfinite(p_before_created_at) then
    raise invalid_parameter_value using message = 'Provide a finite date range and valid archive cursor';
  end if;
  return query select photo.id,photo.report_id,photo.zone_id,photo.stage::text,photo.created_at,photo.storage_path
    from public.sbuild_work_photos photo
    where photo.project_id=p_project_id
      and photo.created_at >= (p_start::timestamp at time zone 'Europe/Kyiv')
      and photo.created_at < ((p_end+1)::timestamp at time zone 'Europe/Kyiv')
      and (p_before_id is null or (photo.created_at,photo.id) < (p_before_created_at,p_before_id))
      and sbuild_private.can_access_work_photo(photo.project_id,photo.report_id,false) is true
      and photo.storage_path ~ ('^' || photo.project_id::text || '/' || photo.report_id::text ||
        '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
    order by photo.created_at desc,photo.id desc limit p_limit;
end;
$$;
revoke execute on function public.sbuild_private_project_photo_archive(uuid,date,date,integer,timestamptz,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.sbuild_private_project_photo_archive(uuid,date,date,integer,timestamptz,uuid)
  to authenticated;
notify pgrst, 'reload schema';
commit;
