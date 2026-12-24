-- Project-authored references complement the checked-in material catalogue.
begin;
create table public.sbuild_project_guidance_revisions (
 operation_id uuid primary key,
 project_id uuid not null references public.sbuild_projects(id),
 guidance_id uuid not null,
 version integer not null check(version>0),
 specialty_slug text not null check(specialty_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(specialty_slug)<=60),
 title text not null check(char_length(title) between 1 and 200),
 guidance text not null check(char_length(guidance) between 1 and 10000),
 source_url text not null check(char_length(source_url) between 9 and 2048
   and source_url ~ '^https://[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+([/?#][^[:space:][:cntrl:]]*)?$'
   and position(chr(92) in source_url)=0),
 conditions text check(char_length(conditions) between 1 and 2000),
 recorded_by uuid not null references public.sbuild_profiles(user_id),
 recorded_at timestamptz not null default statement_timestamp(),
 unique(project_id,guidance_id,version)
);
alter table public.sbuild_project_guidance_revisions enable row level security;
revoke all on public.sbuild_project_guidance_revisions from public,anon,authenticated,service_role;
grant select on public.sbuild_project_guidance_revisions to authenticated;
create policy project_guidance_owner_history on public.sbuild_project_guidance_revisions for select to authenticated
 using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));

create function public.sbuild_save_project_guidance(
 p_operation_id uuid,p_project_id uuid,p_guidance_id uuid,p_expected_version integer,p_specialty_slug text,
 p_title text,p_guidance text,p_source_url text,p_conditions text default null
) returns integer language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 title_value text := btrim(p_title,E' \r\n\t');
 guidance_value text := btrim(p_guidance,E' \r\n\t');
 url_value text := btrim(p_source_url);
 conditions_value text := nullif(btrim(p_conditions,E' \r\n\t'),'');
 saved public.sbuild_project_guidance_revisions%rowtype;
 actual_version integer;
begin
 if actor is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_operation_id is null or p_project_id is null or p_guidance_id is null or p_expected_version is null
   or p_expected_version not between 0 and 2147483646 then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:guidance:'||p_project_id||':'||p_guidance_id,0));
 select * into saved from public.sbuild_project_guidance_revisions where operation_id=p_operation_id;
 if found then
   if (saved.project_id,saved.guidance_id,saved.version-1,saved.specialty_slug,saved.title,saved.guidance,saved.source_url,
       saved.conditions,saved.recorded_by) is distinct from
      (p_project_id,p_guidance_id,p_expected_version,p_specialty_slug,title_value,guidance_value,url_value,conditions_value,actor)
    then raise unique_violation; end if;
   return saved.version;
 end if;
 select coalesce(max(r.version),0) into actual_version from public.sbuild_project_guidance_revisions r
 where r.project_id=p_project_id and r.guidance_id=p_guidance_id;
 if p_expected_version<>actual_version then raise serialization_failure; end if;
 insert into public.sbuild_project_guidance_revisions
 (operation_id,project_id,guidance_id,version,specialty_slug,title,guidance,source_url,conditions,recorded_by)
 values(p_operation_id,p_project_id,p_guidance_id,actual_version+1,p_specialty_slug,title_value,guidance_value,url_value,conditions_value,actor);
 return actual_version+1;
end;
$$;

create function public.sbuild_project_guidance(p_project_id uuid)
returns table(guidance_id uuid,version integer,specialty_slug text,title text,guidance text,source_url text,
 conditions text,recorded_at timestamptz)
language sql stable security definer set search_path = '' as $$
 select distinct on(r.guidance_id) r.guidance_id,r.version,r.specialty_slug,r.title,r.guidance,r.source_url,r.conditions,r.recorded_at
 from public.sbuild_project_guidance_revisions r where r.project_id=p_project_id
 and sbuild_private.can_access_project(p_project_id) is true
 and exists(select 1 from public.sbuild_profiles p where p.user_id=(select auth.uid()) and p.active
   and p.role in ('owner','foreman','technical_director','commercial_director','brigadier','worker','accountant'))
 order by r.guidance_id,r.version desc
$$;
revoke execute on function public.sbuild_save_project_guidance(uuid,uuid,uuid,integer,text,text,text,text,text),
 public.sbuild_project_guidance(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_save_project_guidance(uuid,uuid,uuid,integer,text,text,text,text,text),
 public.sbuild_project_guidance(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
