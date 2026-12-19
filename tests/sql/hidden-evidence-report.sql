-- One real PostgreSQL path, with synthetic roles and metadata only: submitted
-- work -> accepted retake -> finalized -> saved customer report + reviewed archive.
begin;
select set_config('bridge.project','00000000-0000-4000-8000-000000009801',true);
select set_config('bridge.foreign','00000000-0000-4000-8000-000000009802',true);
select set_config('bridge.zone','00000000-0000-4000-8000-000000009803',true);
select set_config('bridge.worker','00000000-0000-4000-8000-000000009811',true);
select set_config('bridge.successor','00000000-0000-4000-8000-000000009812',true);
select set_config('bridge.foreman','00000000-0000-4000-8000-000000009813',true);
select set_config('bridge.owner','00000000-0000-4000-8000-000000009814',true);
select set_config('bridge.client','00000000-0000-4000-8000-000000009815',true);
select set_config('bridge.unshared','00000000-0000-4000-8000-000000009816',true);
select set_config('bridge.outsider','00000000-0000-4000-8000-000000009817',true);
select set_config('bridge.report','00000000-0000-4000-8000-000000009821',true);
select set_config('bridge.path',current_setting('bridge.project')||'/'||current_setting('bridge.report')||'/',true);
select set_config('bridge.receipt',current_setting('bridge.project')||'/checked-receipt.png',true);
select set_config('bridge.png','iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC',true);
insert into public.sbuild_projects values
 (current_setting('bridge.project')::uuid,'Synthetic concealed work','active'),
 (current_setting('bridge.foreign')::uuid,'Separate synthetic site','active');
insert into public.sbuild_profiles values
 (current_setting('bridge.worker')::uuid,'Synthetic worker','worker',true),
 (current_setting('bridge.successor')::uuid,'Synthetic successor','worker',true),
 (current_setting('bridge.foreman')::uuid,'Synthetic foreman','foreman',true),
 (current_setting('bridge.owner')::uuid,'Synthetic owner','owner',true),
 (current_setting('bridge.client')::uuid,'Synthetic customer','client',true),
 (current_setting('bridge.unshared')::uuid,'Unshared customer','client',true),
 (current_setting('bridge.outsider')::uuid,'Other site customer','client',true);
insert into public.sbuild_project_members select current_setting('bridge.project')::uuid, current_setting('bridge.'||role)::uuid
  from unnest(array['worker','successor','foreman','client','unshared']) role;
insert into public.sbuild_project_members values (current_setting('bridge.foreign')::uuid,current_setting('bridge.outsider')::uuid);
insert into public.sbuild_zones (id,project_id,name) values (current_setting('bridge.zone')::uuid,current_setting('bridge.project')::uuid,'Hidden wall A');

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('bridge.worker'),true);
insert into public.sbuild_work_reports (id,project_id,zone_id,worker_id,status,work_date,description,quantity,unit,worker_rate,client_rate)
values (current_setting('bridge.report')::uuid,current_setting('bridge.project')::uuid,current_setting('bridge.zone')::uuid,
 auth.uid(),'submitted','2026-11-23','Concealed wall finish',7.5,'m²',0,null);
insert into storage.objects values ('sbuild-work-photos',
 current_setting('bridge.path')||'00000000-0000-4000-8000-000000009831.png',
 auth.uid()::text,null,'{"mimetype":"image/png","size":69}');
select public.sbuild_register_work_photo(current_setting('bridge.report')::uuid,
 current_setting('bridge.path')||'00000000-0000-4000-8000-000000009831.png','hidden_before_close','Original concealed work');
do $$ begin
  -- Only the registered photo, not an unsupported asset, can become attachment evidence.
  begin
    insert into storage.objects values ('sbuild-work-photos',
      current_setting('bridge.path')||'00000000-0000-4000-8000-000000009832.png',
      auth.uid()::text,null,'{"mimetype":"application/pdf","size":69}');
    perform public.sbuild_register_work_photo(current_setting('bridge.report')::uuid,
      current_setting('bridge.path')||'00000000-0000-4000-8000-000000009832.png','hidden_before_close','wrong media');
    raise exception 'Unexpected media registration';
  exception when check_violation then null; end;
end $$;

-- Pricing takes place in the owner context before first-stage approval.
select set_config('request.jwt.claim.sub',current_setting('bridge.owner'),true);
update public.sbuild_work_reports set worker_rate=27182,client_rate=16.67 where id=current_setting('bridge.report')::uuid;
select public.sbuild_set_work_photo_requirements(current_setting('bridge.report')::uuid,false,false,true,true);
insert into public.sbuild_work_assignments (project_id,zone_id,assigned_to,title) values
 (current_setting('bridge.project')::uuid,current_setting('bridge.zone')::uuid,current_setting('bridge.successor')::uuid,'Inspect concealed work');
select public.sbuild_assign_work_photo_recheck(current_setting('bridge.report')::uuid,
 (select id from public.sbuild_work_assignments where project_id=current_setting('bridge.project')::uuid));
select set_config('request.jwt.claim.sub',current_setting('bridge.foreman'),true);
update public.sbuild_work_reports set status='foreman_approved',foreman_approved_by=auth.uid()
 where id=current_setting('bridge.report')::uuid;

select set_config('request.jwt.claim.sub',current_setting('bridge.successor'),true);
insert into storage.objects values ('sbuild-work-photos',
 current_setting('bridge.path')||'00000000-0000-4000-8000-000000009833.png',
 auth.uid()::text,null,'{"mimetype":"image/png","size":69}');
select set_config('bridge.proof',public.sbuild_submit_work_photo_recheck(current_setting('bridge.report')::uuid,
 current_setting('bridge.path')||'00000000-0000-4000-8000-000000009833.png','Checked before closure')::text,true);

select set_config('request.jwt.claim.sub',current_setting('bridge.owner'),true);
do $$ begin
  begin
    perform public.sbuild_finalize_work_report(current_setting('bridge.report')::uuid);
    raise exception 'Final approval did not respect the pending retake';
  exception when check_violation then null; end;
  if exists (select 1 from public.sbuild_work_report_final_approvals where report_id=current_setting('bridge.report')::uuid)
    then raise exception 'A blocked approval left an approval audit row'; end if;
end $$;
select public.sbuild_review_work_photo_recheck(current_setting('bridge.report')::uuid,current_setting('bridge.proof')::uuid,true,'Approved retake');
select public.sbuild_finalize_work_report(current_setting('bridge.report')::uuid);
do $$ begin
  if not exists (select 1 from public.sbuild_work_report_final_approvals
    where report_id=current_setting('bridge.report')::uuid and approved_by=auth.uid() and approval_route='two_stage')
    then raise exception 'Missing actual accepted two-stage approval'; end if;
end $$;
insert into storage.objects values ('sbuild-receipts',current_setting('bridge.receipt'),auth.uid()::text,null,'{"mimetype":"image/png","size":69}');
reset role;
insert into public.sbuild_expenses (id,project_id,incurred_on,description,amount,receipt_path)
values ('00000000-0000-4000-8000-000000009841',current_setting('bridge.project')::uuid,'2026-11-24','Synthetic protected receipt',39.12,current_setting('bridge.receipt'));
-- The weekly scheduler role may persist the final snapshot; no notification is invoked.
set local role service_role;
select set_config('request.jwt.claim.sub','',true);
select public.sbuild_capture_client_report_week('2026-11-23',current_setting('bridge.project')::uuid);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('bridge.owner'),true);
do $$ begin
  if not exists (select 1 from storage.objects where bucket_id='sbuild-receipts' and name=current_setting('bridge.receipt'))
    or not exists (select 1 from jsonb_array_elements(public.sbuild_owner_expense_summary(current_setting('bridge.project')::uuid)->'items') x
      where x->>'receipt_path'=current_setting('bridge.receipt') and (x->>'amount')::numeric=39.12)
    then raise exception 'Owner cannot read the attached private project receipt'; end if;
end $$;
select public.sbuild_set_customer_snapshot_access(current_setting('bridge.project')::uuid,'2026-11-23',current_setting('bridge.client')::uuid,true);
select public.sbuild_grant_customer_hidden_work_photo(current_setting('bridge.proof')::uuid,current_setting('bridge.client')::uuid,current_setting('bridge.png'));

select set_config('request.jwt.claim.sub',current_setting('bridge.client'),true);
do $$ declare snap jsonb; raster text; begin
  select report into strict snap from public.sbuild_customer_report_snapshots(current_setting('bridge.project')::uuid);
  if jsonb_array_length(snap->'groups')<>1 or jsonb_array_length(snap#>'{groups,0,1}')<>1
     or snap#>>'{groups,0,0}' is distinct from 'Hidden wall A'
     or snap#>>'{groups,0,1,0,description}' is distinct from 'Concealed wall finish'
     or (snap#>>'{groups,0,1,0,quantity}')::numeric is distinct from 7.5::numeric
     or (snap#>>'{groups,0,1,0,subtotal}')::numeric is distinct from 12503::numeric
     or snap::text ~ 'worker_rate|client_rate|worker_id|receipt_path|27182' then
    raise exception 'The shared report changed its quantity, exact cents, scope or visibility';
  end if;
  select image_base64 into strict raster from public.sbuild_customer_hidden_work_archive(current_setting('bridge.project')::uuid);
  if raster is distinct from current_setting('bridge.png') then raise exception 'Expected only the explicitly shared PNG'; end if;
  if exists (select 1 from storage.objects where bucket_id='sbuild-receipts' or name like current_setting('bridge.path')||'%') then
    raise exception 'Customer can read raw work or receipt storage metadata'; end if;
end $$;
do $$ declare actor text; begin
  foreach actor in array array[current_setting('bridge.unshared'),current_setting('bridge.outsider')] loop
    perform set_config('request.jwt.claim.sub',actor,true);
    if exists (select 1 from public.sbuild_customer_report_snapshots(current_setting('bridge.project')::uuid))
      or exists (select 1 from public.sbuild_customer_hidden_work_archive(current_setting('bridge.project')::uuid))
      or exists (select 1 from storage.objects where bucket_id='sbuild-receipts' or name like current_setting('bridge.path')||'%')
      then raise exception 'Visibility escaped the intended project/customer'; end if;
  end loop;
end $$;
reset role;
delete from public.sbuild_project_members where project_id=current_setting('bridge.project')::uuid and user_id=current_setting('bridge.client')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('bridge.client'),true);
do $$ begin
  if exists (select 1 from public.sbuild_customer_report_snapshots(current_setting('bridge.project')::uuid))
    or exists (select 1 from public.sbuild_customer_hidden_work_archive(current_setting('bridge.project')::uuid))
    then raise exception 'Revoked membership retained previously shared customer data'; end if;
end $$;
rollback;
\echo 'Isolated hidden-evidence bridge: exact 7.5 m2 / 12503 cents, reviewed PNG, private receipt, denied unrelated/revoked reads.'
