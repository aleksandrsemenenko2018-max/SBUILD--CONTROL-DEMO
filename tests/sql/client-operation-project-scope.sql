-- Run after client_operation_project_scope.sql in the disposable publication suite.
begin;
insert into public.sbuild_projects (id,name,status)
values ('00000000-0000-4000-8000-000000009761','Retained publication project','active');
insert into public.sbuild_zones (id,project_id,name,kind)
values ('00000000-0000-4000-8000-000000009762','00000000-0000-4000-8000-000000009761','Retained floor','floor');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_enable_client_operations('00000000-0000-4000-8000-000000009761','2026-01-05');
reset role;
insert into sbuild_private.client_operations
  (id,project_id,zone_id,label,quantity,unit,subtotal,closed_by,reviewed_by,reviewed_at)
values ('00000000-0000-4000-8000-000000009763','00000000-0000-4000-8000-000000009761',
  '00000000-0000-4000-8000-000000009762','Retained reviewed work',2,'м²',4200,
  '00000000-0000-4000-8000-000000000911','00000000-0000-4000-8000-000000000912','2026-01-07 10:00:00+02');

-- The common fixture uses a company-wide owner. Make the same owner's project access
-- independently revocable for this rollback-only test, keeping their actual owner role.
create or replace function sbuild_private.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sbuild_profiles profile
    where profile.user_id = (select auth.uid()) and profile.active
      and (profile.role = 'owner' or exists (
        select 1 from public.sbuild_project_members member
        where member.project_id = pid and member.user_id = profile.user_id
      )))
    and pid is distinct from nullif(current_setting('test.publication.denied_project',true),'')::uuid
$$;

set local role authenticated;
do $$
declare
  denied_project constant uuid := '00000000-0000-4000-8000-000000009701';
  denied_operation constant uuid := '00000000-0000-4000-8000-000000009721';
  retained_project constant uuid := '00000000-0000-4000-8000-000000009761';
  retained_operation constant uuid := '00000000-0000-4000-8000-000000009763';
  start_day constant date := '2026-01-01';
  end_day constant date := '2026-01-07';
  read_api text;
begin
  assert exists (select 1 from public.sbuild_client_operation_receipts(denied_project,start_day,end_day)
    where operation_id = denied_operation and length(image_base64) > 0);

  perform set_config('test.publication.denied_project',denied_project::text,true);
  assert sbuild_private.is_owner() and sbuild_private.can_access_project(retained_project)
    and not sbuild_private.can_access_project(denied_project);

  foreach read_api in array array[
    'sbuild_client_operation_lines','sbuild_client_operation_headings','sbuild_client_operation_photos',
    'sbuild_client_operation_charges','sbuild_client_operation_receipts','sbuild_client_operation_receipt_candidates',
    'sbuild_client_operation_dimensions','sbuild_client_operation_documents','sbuild_client_operation_document_candidates',
    'sbuild_client_operation_work_types'
  ] loop
    begin
      execute format('select * from public.%I($1,$2,$3)',read_api) using denied_project,start_day,end_day;
      raise exception '% accepted a request with revoked project access',read_api;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform public.sbuild_client_operation_cutover(denied_project);
    raise exception 'Revoked project access exposed the cutover';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_client_operations_for_review(denied_project);
    raise exception 'Revoked project access exposed the review queue';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_enable_client_operations(denied_project,'2025-12-29');
    raise exception 'Revoked project access allowed the cutover';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_close_client_operation(gen_random_uuid(),denied_project,null,'Unavailable',2,'м²','{}'::uuid[]);
    raise exception 'Revoked project access allowed closure';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_publish_client_operation(denied_operation,start_day,end_day);
    raise exception 'The historical publisher ignored current project access on replay';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_publish_client_operation(denied_operation,start_day,end_day,'{}'::uuid[],'[]');
    raise exception 'The attachment overload ignored current project access on replay';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sbuild_publish_client_operation_v2(denied_operation,start_day,end_day,'{}'::uuid[],'[]','Work type');
    raise exception 'The v2 publisher ignored current project access on replay';
  exception when insufficient_privilege then null;
  end;
  assert public.sbuild_publish_client_operation_v2(retained_operation,start_day,end_day,'{}'::uuid[],'[]','Finishing');
  assert exists (select 1 from public.sbuild_client_operation_lines(retained_project,start_day,end_day)
    where operation_id = retained_operation and subtotal = 4200);
  assert exists (select 1 from public.sbuild_client_operation_work_types(retained_project,start_day,end_day)
    where operation_id = retained_operation and work_type = 'Finishing');

  perform set_config('test.publication.denied_project','',true);
  assert exists (select 1 from public.sbuild_client_operation_documents(denied_project,start_day,end_day)
    where operation_id = denied_operation and document_type = 'receipt' and length(image_base64) > 0);
end;
$$;
rollback;
