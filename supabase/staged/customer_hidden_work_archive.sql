-- Requires private work-photo evidence and client_receipt_png_privacy.sql.
begin;
create table sbuild_private.customer_hidden_work_archive (
  photo_id uuid not null references public.sbuild_work_photos(id),
  customer_id uuid not null references public.sbuild_profiles(user_id),
  project_id uuid not null references public.sbuild_projects(id),
  reviewed_png bytea not null,
  granted_by uuid not null references public.sbuild_profiles(user_id),
  granted_at timestamptz not null default statement_timestamp(),
  revoked_at timestamptz,
  primary key (photo_id,customer_id)
);
alter table sbuild_private.customer_hidden_work_archive enable row level security;
revoke all on sbuild_private.customer_hidden_work_archive from public,anon,authenticated,service_role;

create function public.sbuild_grant_customer_hidden_work_photo(p_photo_id uuid,p_customer_id uuid,p_image_base64 text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  project uuid;
  clean bytea;
begin
  select photo.project_id into project from public.sbuild_work_photos photo
    where photo.id = p_photo_id and photo.stage in ('hidden_before_close','hidden_recheck')
      and sbuild_private.can_access_work_photo(photo.project_id,photo.report_id,false) is true;
  if actor is null or not found or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
  if not exists (select 1 from public.sbuild_profiles p join public.sbuild_project_members m on m.user_id=p.user_id
    where p.user_id=p_customer_id and p.active and p.role='client' and m.project_id=project) then
    raise check_violation using message = 'Select an active client member of the photo project';
  end if;
  if p_image_base64 is null or length(p_image_base64) not between 76 and 699052
    or length(p_image_base64) % 4 <> 0 or p_image_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise invalid_parameter_value using message = 'Provide a reviewed PNG raster';
  end if;
  clean := sbuild_private.sanitize_published_receipt_png(decode(p_image_base64,'base64'));
  insert into sbuild_private.customer_hidden_work_archive(photo_id,customer_id,project_id,reviewed_png,granted_by)
  values (p_photo_id,p_customer_id,project,clean,actor) on conflict do nothing;
  if not exists (select 1 from sbuild_private.customer_hidden_work_archive
    where photo_id=p_photo_id and customer_id=p_customer_id and reviewed_png=clean and revoked_at is null) then
    raise check_violation using message = 'A reviewed archive grant cannot be replaced or reactivated';
  end if;
end;
$$;
create function public.sbuild_revoke_customer_hidden_work_photo(p_photo_id uuid,p_customer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
  update sbuild_private.customer_hidden_work_archive a set revoked_at=statement_timestamp()
    where a.photo_id=p_photo_id and a.customer_id=p_customer_id and a.revoked_at is null
      and sbuild_private.can_access_project(a.project_id) is true;
end;
$$;
create function public.sbuild_customer_hidden_work_archive(p_project_id uuid)
returns table(image_base64 text,granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select replace(encode(a.reviewed_png,'base64'),chr(10),''),a.granted_at
  from sbuild_private.customer_hidden_work_archive a
  join public.sbuild_profiles p on p.user_id=a.customer_id and p.active and p.role='client'
  join public.sbuild_project_members m on m.user_id=p.user_id and m.project_id=a.project_id
  where a.project_id=p_project_id and a.customer_id=(select auth.uid()) and a.revoked_at is null
    and sbuild_private.can_access_project(a.project_id) is true
  order by a.granted_at desc,a.photo_id
$$;
create function public.sbuild_customer_hidden_work_projects()
returns table(project_id uuid,name text)
language sql stable security definer set search_path = '' as $$
  select distinct project.id,project.name::text
  from sbuild_private.customer_hidden_work_archive a
  join public.sbuild_projects project on project.id=a.project_id
  join public.sbuild_profiles p on p.user_id=a.customer_id and p.active and p.role='client'
  join public.sbuild_project_members m on m.user_id=p.user_id and m.project_id=a.project_id
  where a.customer_id=(select auth.uid()) and a.revoked_at is null
    and sbuild_private.can_access_project(a.project_id) is true
  order by project.name::text,project.id
$$;

create function public.sbuild_customer_hidden_work_candidates(p_photo_id uuid)
returns table(customer_id uuid,name text,share_state text)
language sql stable security definer set search_path = '' as $$
  select p.user_id,p.full_name::text,
    case when a.photo_id is null then 'unshared' when a.revoked_at is null then 'shared' else 'revoked' end
  from public.sbuild_work_photos photo
  join public.sbuild_project_members m on m.project_id=photo.project_id
  join public.sbuild_profiles p on p.user_id=m.user_id and p.active and p.role='client'
  left join sbuild_private.customer_hidden_work_archive a on a.photo_id=photo.id and a.customer_id=p.user_id
  where photo.id=p_photo_id and photo.stage in ('hidden_before_close','hidden_recheck')
    and (select auth.uid()) is not null and sbuild_private.is_owner() is true
    and sbuild_private.can_access_work_photo(photo.project_id,photo.report_id,false) is true
  order by p.full_name,p.user_id
$$;
revoke execute on function public.sbuild_customer_hidden_work_projects(),
 public.sbuild_customer_hidden_work_candidates(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_customer_hidden_work_projects(),
 public.sbuild_customer_hidden_work_candidates(uuid) to authenticated;

revoke execute on function public.sbuild_grant_customer_hidden_work_photo(uuid,uuid,text),
 public.sbuild_revoke_customer_hidden_work_photo(uuid,uuid),public.sbuild_customer_hidden_work_archive(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_grant_customer_hidden_work_photo(uuid,uuid,text),
 public.sbuild_revoke_customer_hidden_work_photo(uuid,uuid),public.sbuild_customer_hidden_work_archive(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
