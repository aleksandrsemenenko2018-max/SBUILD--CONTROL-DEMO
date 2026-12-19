-- Approval is a record of an exact saved import version. Operational estimates are untouched.
begin;
create table public.sbuild_estimate_import_version_approvals (
 operation_id uuid primary key,
 project_id uuid not null references public.sbuild_projects(id),
 import_id uuid not null,
 version integer not null check(version>0),
 title text not null,
 row_count integer not null check(row_count>0),
 snapshot_sha256 text not null check(snapshot_sha256 ~ '^[0-9a-f]{64}$'),
 approved_by uuid not null references public.sbuild_profiles(user_id),
 approved_at timestamptz not null default statement_timestamp(),
 unique(project_id,import_id,version)
);
alter table public.sbuild_estimate_import_version_approvals enable row level security;
revoke all on public.sbuild_estimate_import_version_approvals from public,anon,authenticated,service_role;
grant select on public.sbuild_estimate_import_version_approvals to authenticated;
create policy estimate_import_version_approval_read on public.sbuild_estimate_import_version_approvals
 for select to authenticated using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));

create function public.sbuild_approve_estimate_import_version(
 p_operation_id uuid,p_project_id uuid,p_import_id uuid,p_version integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 snapshot jsonb;
 rows_value jsonb;
 row_total integer;
 snapshot_digest text;
 saved public.sbuild_estimate_import_version_approvals%rowtype;
begin
 if actor is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_operation_id is null or p_project_id is null or p_import_id is null or p_version is null or p_version<1 then
   raise invalid_parameter_value;
 end if;
 -- The estimate importer may be deployed separately. Never infer data or fall back to its latest version.
 if to_regprocedure('public.sbuild_get_estimate_import(uuid,uuid,integer)') is not null then
   execute 'select to_jsonb(source) from public.sbuild_get_estimate_import($1,$2,$3) source'
     into strict snapshot using p_project_id,p_import_id,p_version;
 elsif to_regprocedure('public.sbuild_get_estimate_import(uuid,uuid,bigint)') is not null then
   execute 'select to_jsonb(source) from public.sbuild_get_estimate_import($1,$2,$3) source'
     into strict snapshot using p_project_id,p_import_id,p_version::bigint;
 else
   raise object_not_in_prerequisite_state using message='The saved estimate import backend is unavailable';
 end if;
 rows_value := snapshot->'rows';
 if snapshot->>'project_id' is distinct from p_project_id::text
   or snapshot->>'import_id' is distinct from p_import_id::text
   or snapshot->>'version' is distinct from p_version::text
   or jsonb_typeof(snapshot->'title') is distinct from 'string' or nullif(btrim(snapshot->>'title'),'') is null
   or jsonb_typeof(rows_value) is distinct from 'array' then
   raise check_violation using message='The requested saved estimate import version could not be verified';
 end if;
 row_total := jsonb_array_length(rows_value);
 if row_total=0 or snapshot->>'row_count' is distinct from row_total::text or exists (
   select 1 from jsonb_array_elements(rows_value) as item(row_value)
   where jsonb_typeof(row_value) is distinct from 'object'
     or jsonb_typeof(row_value->'label') is distinct from 'string' or nullif(btrim(row_value->>'label'),'') is null
     or jsonb_typeof(row_value->'unit') is distinct from 'string' or nullif(btrim(row_value->>'unit'),'') is null
     or case when jsonb_typeof(row_value->'quantity')='number' then (row_value->>'quantity')::numeric <=0 else true end
 ) then raise check_violation using message='The saved estimate version has missing or unverified rows'; end if;
 snapshot_digest := encode(sha256(convert_to(jsonb_build_object('project_id',p_project_id,'import_id',p_import_id,
   'version',p_version,'title',snapshot->>'title','rows',rows_value)::text,'UTF8')),'hex');
 insert into public.sbuild_estimate_import_version_approvals(operation_id,project_id,import_id,version,title,row_count,snapshot_sha256,approved_by)
 values(p_operation_id,p_project_id,p_import_id,p_version,snapshot->>'title',row_total,snapshot_digest,actor)
 on conflict do nothing;
 select * into saved from public.sbuild_estimate_import_version_approvals where operation_id=p_operation_id;
 if not found or (saved.project_id,saved.import_id,saved.version,saved.snapshot_sha256,saved.approved_by)
    is distinct from (p_project_id,p_import_id,p_version,snapshot_digest,actor) then
   raise unique_violation using message='The estimate version or operation ID was already approved';
 end if;
 return p_operation_id;
end;
$$;
revoke execute on function public.sbuild_approve_estimate_import_version(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_approve_estimate_import_version(uuid,uuid,uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
