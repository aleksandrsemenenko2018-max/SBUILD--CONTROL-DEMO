-- Use the disposable quality-checklist fixture after independent review and order checks.
begin;
insert into public.sbuild_projects values
 ('00000000-0000-4000-8000-000000007051'),('00000000-0000-4000-8000-000000007052');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000007151','Director','owner',true),
 ('00000000-0000-4000-8000-000000007152','Plasterer','worker',true),
 ('00000000-0000-4000-8000-000000007153','Other site foreman','foreman',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000007051','00000000-0000-4000-8000-000000007152'),
 ('00000000-0000-4000-8000-000000007052','00000000-0000-4000-8000-000000007153');
set local role authenticated;
select set_config('test.pause.checklist','00000000-0000-4000-8000-000000007451',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007152',true);
insert into public.sbuild_quality_checklists(id,project_id,items,created_by,ordered_steps)
values (current_setting('test.pause.checklist')::uuid,'00000000-0000-4000-8000-000000007051',
 '[{"text":"Verify substrate","done":false},{"text":"Wait for specified drying","done":false}]',auth.uid(),true);

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007151',true);
select public.sbuild_configure_checklist_pause(current_setting('test.pause.checklist')::uuid,2,7200,'drying','Project specification');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007153',true);
do $$ begin
  begin
    perform public.sbuild_start_checklist_pause(current_setting('test.pause.checklist')::uuid,2);
    raise exception 'Foreign start accepted';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000007152',true);
do $$ declare
 target uuid := current_setting('test.pause.checklist')::uuid;
 started timestamptz;
begin
 update public.sbuild_quality_checklists set items=jsonb_set(items,'{0,done}','true') where id=target;
 begin
   update public.sbuild_quality_checklists set items=jsonb_set(items,'{1,done}','true') where id=target;
   raise exception 'An unstarted pause completed';
 exception when check_violation then null; end;
 started := public.sbuild_start_checklist_pause(target,2);
 assert started <= clock_timestamp();
 assert public.sbuild_start_checklist_pause(target,2)=started;
 begin
   update public.sbuild_quality_checklists set items=jsonb_set(items,'{1,done}','true') where id=target;
   raise exception 'An unelapsed pause completed';
 exception when check_violation then null; end;
 begin
   update public.sbuild_quality_pause_starts set started_at='2020-01-01';
   raise exception 'An authenticated user backdated a start';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Disposable fixture only: represent elapsed wall time without sleeping.
update public.sbuild_quality_pause_starts set started_at=clock_timestamp()-interval '3 hours'
  where checklist_id=current_setting('test.pause.checklist')::uuid;
set local role authenticated;
update public.sbuild_quality_checklists set items=jsonb_set(items,'{1,done}','true'),status='submitted'
  where id=current_setting('test.pause.checklist')::uuid;
do $$ begin
 assert exists(select 1 from public.sbuild_quality_checklists
   where id=current_setting('test.pause.checklist')::uuid and status='submitted');
end $$;
rollback;
