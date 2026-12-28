-- Read-only metadata only. Do not export function bodies or object names from storage.
begin read only;
select n.nspname,p.oid::regprocedure as signature,p.prosecdef,
 has_function_privilege('authenticated',p.oid,'execute') as signed_in,
 has_function_privilege('anon',p.oid,'execute') as anonymous,
 p.prosrc ilike '%can_access_project%' as uses_helper,
 p.prosrc ~* 'sbuild_project_members|sbuild_profiles' as direct_reference
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','sbuild_private') and p.prokind='f'
and (p.prosecdef or p.prosrc ~* 'sbuild_project_members|sbuild_profiles|can_access_project')
order by 1,2;
select schemaname,tablename,policyname,cmd,permissive,roles,
 concat(qual,with_check) ~* 'sbuild_project_members|sbuild_profiles' as direct_reference
from pg_policies where schemaname in ('public','storage') order by 1,2,3;
select table_name,column_name,data_type,is_nullable,column_default is not null as has_default
 from information_schema.columns where table_schema='public' and table_name in ('sbuild_project_members','sbuild_profiles','sbuild_projects')
 order by 1,ordinal_position;
rollback;
