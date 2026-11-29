begin;
select set_config('sbuild_test.legacy', '00000000-0000-4000-8000-000000005604', true);
select set_config('sbuild_test.report', '00000000-0000-4000-8000-000000005605', true);
select set_config('sbuild_test.project', '00000000-0000-4000-8000-000000005601', true);
select set_config('sbuild_test.director', '00000000-0000-4000-8000-000000005602', true);
select set_config('sbuild_test.worker', '00000000-0000-4000-8000-000000005603', true);
select set_config('sbuild_test.path', current_setting('sbuild_test.project') || '/' ||
  current_setting('sbuild_test.report') || '/00000000-0000-4000-8000-000000005610.jpg', true);
do $$
begin
  begin
    insert into public.sbuild_work_reports (id, project_id, worker_id, status)
    values ('00000000-0000-4000-8000-000000005606', current_setting('sbuild_test.project')::uuid,
      current_setting('sbuild_test.worker')::uuid, 'owner_approved');
    raise exception 'New report inserted directly as finalized';
  exception when check_violation then null;
  end;
end;
$$;
insert into public.sbuild_work_reports (id, project_id, worker_id, status)
values (current_setting('sbuild_test.report')::uuid, current_setting('sbuild_test.project')::uuid,
 current_setting('sbuild_test.worker')::uuid, 'foreman_approved');

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.director'), true);
-- Old API callers still update only the existing flags.
select public.sbuild_set_work_photo_requirements(current_setting('sbuild_test.legacy')::uuid, false, false, false, false);
select public.sbuild_set_work_photo_requirements(current_setting('sbuild_test.report')::uuid, false, false, false, false);
do $$
begin
  if not exists (select 1 from public.sbuild_work_photo_requirements where report_id = current_setting('sbuild_test.report')::uuid
      and required_during)
    or not exists (select 1 from public.sbuild_work_photo_requirements where report_id = current_setting('sbuild_test.legacy')::uuid
      and not required_during) then
    raise exception 'New reports must default on without rewriting legacy requirements';
  end if;
end;
$$;
select public.sbuild_set_work_photo_requirements(current_setting('sbuild_test.report')::uuid,
 false, false, false, false, false);
select public.sbuild_set_work_photo_requirements(current_setting('sbuild_test.report')::uuid,
 false, false, false, false, true);

select set_config('request.jwt.claim.sub', current_setting('sbuild_test.worker'), true);
do $$ begin
  begin
    perform public.sbuild_set_work_photo_requirements(current_setting('sbuild_test.report')::uuid,
      false, false, false, false, false);
    raise exception 'A worker can remove the during-work requirement';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
update public.sbuild_work_reports set status = 'owner_approved'
where id = current_setting('sbuild_test.legacy')::uuid;
do $$ begin
  begin
    update public.sbuild_work_reports set status = 'owner_approved' where id = current_setting('sbuild_test.report')::uuid;
    raise exception 'A new required report can close without a during-work photo';
  exception when check_violation then null;
  end;
end $$;

set local role authenticated;
insert into storage.objects (bucket_id,name,owner_id,metadata)
values ('sbuild-work-photos', current_setting('sbuild_test.path'), auth.uid()::text, '{"mimetype":"image/jpeg","size":100}');
select public.sbuild_register_work_photo(current_setting('sbuild_test.report')::uuid,
 current_setting('sbuild_test.path'), 'during', '');
reset role;
update public.sbuild_work_reports set status = 'owner_approved' where id = current_setting('sbuild_test.report')::uuid;
do $$
begin
  if not exists (select 1 from public.sbuild_work_reports r
      where r.id = current_setting('sbuild_test.report')::uuid and r.status = 'owner_approved') then
    raise exception 'The registered photo did not allow final approval';
  end if;
  if (select count(*) from public.sbuild_audit_log
      where entity_id = current_setting('sbuild_test.report')::uuid and details->'current' ? 'required_during') <> 2 then
    raise exception 'Enabling and disabling the requirement did not leave auditable changes';
  end if;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('sbuild_test.director'), true);
do $$ begin
  begin
    perform public.sbuild_set_work_photo_requirements(current_setting('sbuild_test.report')::uuid, false, false, false, false, false);
    raise exception 'Director changed a finalized report requirement';
  exception when check_violation then null;
  end;
end $$;
rollback;
