-- Uses the isolated client-report snapshot fixture. The importer below is a mock contract only.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ begin
 begin
  perform public.sbuild_approve_estimate_import_version(gen_random_uuid(),'00000000-0000-4000-8000-000000000901',
   '00000000-0000-4000-8000-000000009931',1);
  raise exception 'Approval succeeded without a deployed import backend';
 exception when object_not_in_prerequisite_state then null; end;
end $$;
reset role;
create function public.sbuild_get_estimate_import(p_project_id uuid,p_import_id uuid,p_version integer)
returns jsonb language sql stable as $$
 select case when p_version=9 then null else jsonb_build_object(
  'project_id',p_project_id,'import_id',p_import_id,'version',case when p_version=2 then 1 else p_version end,
  'title',coalesce(nullif(current_setting('test.estimate.title',true),''),'Saved estimate'),'row_count',1,
  'rows',case when p_version=3 then '[]'::jsonb else '[{"label":"Plaster","unit":"m²","quantity":20}]'::jsonb end
 ) end
$$;
set local role authenticated;
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000000901';
 draft_id constant uuid := '00000000-0000-4000-8000-000000009931';
 op constant uuid := '00000000-0000-4000-8000-000000009932';
 wrong integer;
begin
 assert public.sbuild_approve_estimate_import_version(op,project,draft_id,1)=op;
 assert public.sbuild_approve_estimate_import_version(op,project,draft_id,1)=op;
 assert exists(select 1 from public.sbuild_estimate_import_version_approvals where operation_id=op
   and title='Saved estimate' and row_count=1 and length(snapshot_sha256)=64);
 foreach wrong in array array[2,3,9] loop
   begin
    perform public.sbuild_approve_estimate_import_version(gen_random_uuid(),project,draft_id,wrong);
    raise exception 'Invalid version approved: %',wrong;
   exception when check_violation then null; end;
 end loop;
 begin
   perform public.sbuild_approve_estimate_import_version(gen_random_uuid(),project,draft_id,1);
   raise exception 'A second approval was recorded';
 exception when unique_violation then null; end;
 perform set_config('test.estimate.title','Changed stored title',true);
 begin
   perform public.sbuild_approve_estimate_import_version(op,project,draft_id,1);
   raise exception 'Changed stored snapshot accepted as an exact retry';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
 assert not exists(select 1 from public.sbuild_estimate_import_version_approvals);
 begin
  perform public.sbuild_approve_estimate_import_version(gen_random_uuid(),'00000000-0000-4000-8000-000000000901',
   '00000000-0000-4000-8000-000000009931',1);
  raise exception 'Worker approved an import';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
