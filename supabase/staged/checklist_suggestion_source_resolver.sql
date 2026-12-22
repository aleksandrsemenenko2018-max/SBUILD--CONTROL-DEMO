begin;
create function sbuild_private.resolve_checklist_suggestion_source(pid uuid,zid uuid,specialty_name text,system_name text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a uuid := (select auth.uid()); result jsonb;
begin
 if a is null or sbuild_private.can_manage_project(pid) is distinct from true
   or not exists (select 1 from public.sbuild_profiles p where p.user_id=a and p.active is true and p.role in ('owner','foreman')) then
   raise insufficient_privilege;
 end if;
 if not exists(select 1 from public.sbuild_zones z where z.id=zid and z.project_id=pid) then
   raise insufficient_privilege;
 end if;
 select case when count(*)=1 then jsonb_build_object('sourceId',min(s.source_id),'sourceVersion',min(s.source_version)) end
 into result
 from sbuild_private.checklist_suggestion_sources s
 where s.specialty=specialty_name and s.work_system=system_name and s.enabled is true;
 return result;
end $$;
revoke all on function sbuild_private.resolve_checklist_suggestion_source(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function sbuild_private.resolve_checklist_suggestion_source(uuid,uuid,text,text) to authenticated;
create function public.sbuild_resolve_checklist_suggestion_source(p_project_id uuid,p_zone_id uuid,p_specialty text,p_system text)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select sbuild_private.resolve_checklist_suggestion_source($1,$2,$3,$4)
$$;
revoke all on function public.sbuild_resolve_checklist_suggestion_source(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_resolve_checklist_suggestion_source(uuid,uuid,text,text) to authenticated;
commit;
