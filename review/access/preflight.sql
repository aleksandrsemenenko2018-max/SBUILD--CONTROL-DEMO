-- Read only. Run before up.sql. Compare the exact lists too, not only counts.
begin read only;
with exposed as (
 select p.oid,p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prokind='f' and has_function_privilege('authenticated',p.oid,'execute')
)
select count(*) as public_authenticated,
 count(*) filter(where prosrc ~* '\msbuild_(profiles|project_members)\M') as direct_staff
from exposed;
select c.oid::regclass as affected_table, count(*) over() as affected_count
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and starts_with(c.relname,'sbuild_') and c.relkind='r' and c.relrowsecurity
and (c.relname='sbuild_projects' or exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='project_id' and not a.attisdropped))
order by 1;
select id,public from storage.buckets order by id;
select count(*) as conflicting_hooks from pg_db_role_setting s,unnest(s.setconfig) v
 where (s.setrole=0 or s.setrole='authenticator'::regrole) and v like 'pgrst.db_pre_request=%';
select to_regnamespace('sbuild_admission') is not null as already_installed;
select p.oid::regprocedure as signature,pg_get_userbyid(p.proowner) as owner,p.prosecdef,
 has_function_privilege('authenticated',p.oid,'execute') as authenticated,
 has_function_privilege('anon',p.oid,'execute') as anonymous,
 encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') as body_sha256
from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
 ('sbuild_worker_report_issues','sbuild_worker_resolve_report_issue','sbuild_set_staff_active',
 'sbuild_add_project_staff_by_nickname','sbuild_set_project_staff_title','sbuild_revoke_project_membership')
order by 1;
rollback;
