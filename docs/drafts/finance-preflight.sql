set local search_path=pg_catalog;
set local lock_timeout='5s';
select pg_advisory_xact_lock(hashtextextended('sbuild:finance:installation',0));
do $check$
declare name text; item record; target regprocedure;
begin
 foreach name in array array['price_queue','price_decisions','volume_events','retired_prices','volume_attachments',
    'unfinished_work','volume_price_state','final_work_prices'] loop
   if to_regclass('sbuild_private.'||name) is not null then
    raise exception 'Existing finance object %. Stop and reconcile installed version.',name;
   end if;
 end loop;
 for item in select * from (values
   ('public.sbuild_work_reports','record_work_report_history'),
   ('public.sbuild_work_reports','capture_work_report_receipt'),
   ('public.sbuild_work_reports','zz_work_report_return'),
   ('public.sbuild_work_reports','enforce_work_report_final_delegation'),
   ('public.sbuild_work_reports','zz_enforce_work_report_estimate_item'),
   ('public.sbuild_work_reports','zzz_enforce_estimate_fixed_worker_rate'),
   ('public.sbuild_work_reports','sbuild_require_accepted_work_photo_recheck'),
   ('public.sbuild_work_reports','require_during_work_photo'),
   ('public.sbuild_work_reports','require_work_photo_subjects'),
   ('public.sbuild_work_photos','sbuild_enforce_work_recheck_uploader'),
   ('public.sbuild_issues','enforce_project_issue_submission_block'),
   ('sbuild_private.client_operation_publications','capture_client_operation_headings'),
   ('sbuild_private.client_operation_receipts','sanitize_new_publication_receipt'),
   ('sbuild_private.client_report_issues','capture_client_report_issue_evidence')
 ) t(tbl,trg) loop
  if not exists(select from pg_trigger where tgrelid=to_regclass(item.tbl) and tgname=item.trg and tgenabled in ('O','A'))
  then raise exception 'Missing or disabled trigger %.%',item.tbl,item.trg; end if;
 end loop;
 foreach name in array array[
   'public.sbuild_register_submitted_report_issue(uuid,uuid,jsonb)',
   'public.sbuild_register_work_photo(uuid,text,text,text)',
   'public.sbuild_register_work_photo_v2(uuid,text,text,text,text)',
   'public.sbuild_submit_work_photo_recheck(uuid,text,text)',
   'public.sbuild_review_work_photo_recheck(uuid,uuid,boolean,text)',
   'public.sbuild_return_work_report(uuid,text)','public.sbuild_resubmit_work_report(uuid,text,numeric)',
   'public.sbuild_set_preapproval_worker_report_rate(uuid,uuid,uuid,numeric,numeric,text)',
   'public.sbuild_finalize_work_report(uuid)','public.sbuild_review_weekly_payroll(uuid,uuid,date,integer,text,text)',
   'public.sbuild_record_weekly_payout(uuid,uuid,date)','public.sbuild_review_client_operation(uuid)',
   'public.sbuild_publish_client_operation(uuid,date,date,uuid[],jsonb)',
   'public.sbuild_publish_client_operation_v2(uuid,date,date,uuid[],jsonb,text)',
   'public.sbuild_client_operation_documents(uuid,date,date)',
   'public.sbuild_confirm_client_report_expense_evidence(uuid,uuid,uuid,uuid,text,text,text,uuid,boolean)'
 ] loop
   target:=to_regprocedure(name);
   if target is null or not has_function_privilege('authenticated',target,'execute')
    or has_function_privilege('anon',target,'execute') then raise exception 'Missing RPC or unsafe permissions %',name; end if;
 end loop;
 if not exists(select from pg_trigger where tgrelid='public.sbuild_work_reports'::regclass
    and tgfoid='sbuild_private.enforce_work_report_return()'::regprocedure and tgname='zz_work_report_return'
    and tgtype=23 and tgenabled in ('O','A') and tgqual is null)
 then raise exception 'Expected row-level return validation'; end if;
 if not exists(select from pg_class where oid='storage.objects'::regclass and relrowsecurity)
   or not exists(select from pg_policy where polrelid='storage.objects'::regclass and polname='report_photo_object_insert' and not polpermissive)
   or has_table_privilege('authenticated','sbuild_private.work_report_receipts','INSERT,UPDATE,DELETE')
   or has_table_privilege('authenticated','public.sbuild_work_photos','INSERT,UPDATE,DELETE')
 then raise exception 'Check Storage, evidence and receipt permissions'; end if;
end $check$;

-- A legacy BEFORE trigger can reject author resubmission before the more
-- restrictive zz_work_report_return validates the edit. Only adapt the known
-- definition. Keep all its approval checks, audit, owner and role restrictions.
do $legacy$
declare fn regprocedure:=to_regprocedure('sbuild_private.enforce_work_report_approval()');
 source text; ddl text; marker constant text:='if actor_role not in (''owner'',''foreman'',''technical_director'') or new.foreman_approved_by';
begin
 if exists(select from pg_trigger where tgrelid='public.sbuild_work_reports'::regclass
   and tgname='sbuild_enforce_report_approval' and tgenabled in ('O','A')) then
  select prosrc,pg_get_functiondef(oid) into source,ddl from pg_proc where oid=fn
   and oid=(select tgfoid from pg_trigger where tgrelid='public.sbuild_work_reports'::regclass and tgname='sbuild_enforce_report_approval');
  if encode(sha256(convert_to(source,'UTF8')),'hex') is distinct from '6fe098a385ac6bb20829ba2dc46ed53323c24ba4a5a513ecb03217c816f6370c'
    or cardinality(string_to_array(source,marker))<>2 then raise exception 'Unreviewed legacy approval guard'; end if;
  execute replace(ddl,marker,$patch$if (actor_role not in ('owner','foreman','technical_director') and
     (old.status='returned' and new.status='submitted' and old.worker_id=actor and
      actor_role in ('worker','brigadier') and new.return_reason is null and
      sbuild_private.can_access_project(old.project_id)) is not true) or new.foreman_approved_by$patch$);
 end if;
end $legacy$;
