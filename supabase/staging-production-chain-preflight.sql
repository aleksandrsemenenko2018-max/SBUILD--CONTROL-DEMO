-- Read-only structural preflight for an already isolated baseline copy.
-- It neither queries application rows nor establishes source provenance.
begin read only;
set local search_path = pg_catalog;
set local statement_timeout = '10s';

do $$
declare
  missing text;
begin
  with required_tables (relation, columns) as (
    values
      ('public.sbuild_profiles', array['user_id','full_name','role','active']),
      ('public.sbuild_projects', array['id','name','status']),
      ('public.sbuild_project_members', array['project_id','user_id']),
      ('public.sbuild_zones', array['id','project_id','parent_id','name']),
      ('public.sbuild_work_reports', array['id','project_id','zone_id','worker_id','status','work_date',
        'description','quantity','unit','catalog_id','worker_rate','client_rate','foreman_approved_by','owner_approved_by']),
      ('public.sbuild_estimate_items', array['id','project_id','zone_id','catalog_id','description','unit','quantity']),
      ('public.sbuild_material_requests', array['id','project_id','zone_id','status']),
      ('public.sbuild_inventory_movements', array['id','project_id','zone_id','request_id','material_name','unit',
        'quantity','kind','transfer_group','purchase_price','customer_price','created_at']),
      ('public.sbuild_work_photo_requirements', array['report_id','required_before','required_after','hidden_work','requires_recheck']),
      ('public.sbuild_work_photos', array['id','project_id','zone_id','report_id','uploaded_by','stage','storage_path','note']),
      ('public.sbuild_quality_checklists', array['id','project_id','zone_id','report_id','items','status','created_by']),
      ('public.sbuild_attendance_daily', array['id','project_id','worker_id','work_date','present','notes','created_by','updated_at']),
      ('public.sbuild_weekly_payouts', array['id','project_id','worker_id','week_start','amount','status','paid_on','recorded_by','updated_at']),
      ('public.sbuild_expenses', array['id','project_id','description','amount','incurred_on','receipt_path']),
      ('public.sbuild_audit_log', array['actor_id','entity_table','entity_id','action','details']),
      ('storage.objects', array['bucket_id','name','owner_id','owner','metadata'])
  ), required_functions (signature, result_type) as (
    values
      ('auth.uid()', 'uuid'),
      ('sbuild_private.is_owner()', 'boolean'),
      ('sbuild_private.can_access_project(uuid)', 'boolean'),
      ('sbuild_private.can_manage_project(uuid)', 'boolean'),
      ('storage.foldername(text)', 'text[]'),
      ('public.sbuild_record_inventory(uuid,text,text,text,numeric,uuid,uuid,numeric,numeric,text,uuid,text)', 'uuid')
  ), resolved_tables as (
    select expected.relation, expected.columns, actual.oid
    from required_tables expected
    left join pg_class actual on actual.oid = to_regclass(expected.relation)
      and actual.relkind in ('r','p')
  ), problems (description) as (
    select 'schema: ' || expected.name
    from (values ('auth'),('storage'),('sbuild_private')) expected(name)
    where to_regnamespace(expected.name) is null
    union all
    select 'principal: ' || expected.name
    from (values ('anon',false),('authenticated',false),('service_role',true)) expected(name, may_bypass_rls)
    where not exists (
      select 1 from pg_roles role
      where role.rolname = expected.name and not role.rolsuper and not role.rolcanlogin
        and role.rolbypassrls = expected.may_bypass_rls
    )
    union all
    select 'table: ' || relation from resolved_tables where oid is null
    union all
    select 'column: ' || resolved.relation || '.' || expected.name
    from resolved_tables resolved
    cross join lateral unnest(resolved.columns) expected(name)
    where resolved.oid is not null and not exists (
      select 1 from pg_attribute column_info where column_info.attrelid = resolved.oid
        and column_info.attname = expected.name and column_info.attnum > 0 and not column_info.attisdropped
    )
    union all
    select 'function: ' || expected.signature || ' -> ' || expected.result_type
    from required_functions expected
    where not exists (
      select 1 from pg_proc routine where routine.oid = to_regprocedure(expected.signature)
        and routine.prokind = 'f' and not routine.proretset and routine.prorettype = to_regtype(expected.result_type)
    )
  )
  select string_agg(description, E'\n' order by description) into missing from problems;

  if missing is not null then
    raise object_not_in_prerequisite_state using
      message = 'The staging production-chain baseline has missing or incompatible catalog objects',
      detail = missing;
  end if;
  raise notice 'Production-chain catalog prerequisites are present. Provenance, policies and deployment remain unverified.';
end;
$$;

rollback;
