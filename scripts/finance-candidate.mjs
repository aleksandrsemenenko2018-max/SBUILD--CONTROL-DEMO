// Build a disposable overlay from the reviewed bodies. Fail if those inputs drift.
// The final cycle adds scoped triggers without replacing existing report guards.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
function body(file,name){
 const source=read('supabase/staged/'+file+'.sql');
 const key='function '+name+'(';
 const i=source.indexOf(key), end=source.indexOf('$$;',i);
 if(i<0||end<0)throw Error(name);
 return 'create or replace '+source.slice(i,end+3);
}
function edit(text,old,replacement){
 if(text.split(old).length!==2)throw Error('Expected one anchor: '+old);
 return text.replace(old,()=>replacement);
}
export function financeCandidate(options={}){
 return assemble(options,read('docs/drafts/finance-pricing.sql'));
}
function assemble({brigade=true,operations=true},pricing){
 const parts=[pricing];
 const share=body('customer_snapshot_access','public.sbuild_set_customer_snapshot_access');
 parts.push(edit(share,'  if p_allowed and not exists (',`
  if p_allowed and (exists(select from sbuild_private.unfinished_work where project_id=p_project_id
     and work_date between p_week_start and p_week_start+6)
    or exists(select from sbuild_private.final_work_prices where project_id=p_project_id
     and work_date between p_week_start and p_week_start+6 and client_rate is null))
  then raise check_violation; end if;
  -- Keep revocation available. Never rewrite previously stored snapshots.
  if p_allowed and not exists(
    select from public.sbuild_client_report_snapshots s where s.project_id=p_project_id and s.week_start=p_week_start
     and s.report->'unpricedCount'='0'::jsonb
     and jsonb_typeof(s.report->'groups')='array'
     and not exists(select from jsonb_array_elements(s.report->'groups') g
       cross join lateral jsonb_array_elements(g->1) entry
       where jsonb_typeof(entry->'subtotal') is distinct from 'number')
  ) then raise check_violation using message='Incomplete snapshot cannot be issued'; end if;
  if p_allowed and not exists (`));
 const production=body('worker_production_finance','sbuild_private.worker_production_finance');
 parts.push(edit(production, "from public.sbuild_work_reports report\n    where report.project_id = pid and report.status = 'owner_approved'",`from (
      select f.worker_id,f.quantity,f.unit,f.worker_rate,f.project_id,f.work_date from sbuild_private.final_work_prices f
      union all
      select v.actor,v.quantity,v.unit,null::numeric,v.project_id,v.work_date from sbuild_private.unfinished_work v
    ) report where report.project_id=pid`));
 const submit=body('work_report_submit_once','public.sbuild_submit_work_reports_once');
 parts.push(edit(submit,'  insert into public.sbuild_work_reports',`
  if exists(select from jsonb_array_elements(p_measures) x where x->>'worker_rate' is null or x->>'client_rate' is null)
  then return public.sbuild_submit_work_volumes_once(p_project_id,p_submission_id,p_zone_id,p_work_date,p_measures); end if;
  if sbuild_private.volume_reserved(p_submission_id) then raise invalid_parameter_value; end if;
  insert into public.sbuild_work_reports`));
 const totals=body(brigade?'brigade_pay':'attendance_weekly_payroll',brigade?'sbuild_private.base_work_week_totals':'sbuild_private.work_week_totals');
 parts.push(edit(totals,"from public.sbuild_work_reports report\n  where report.project_id = pid and report.status = 'owner_approved'",`from (
    select worker_id,quantity,worker_rate,project_id,work_date from sbuild_private.final_work_prices
    union all
    select actor,quantity,null::numeric,project_id,work_date from sbuild_private.unfinished_work
  ) report where report.project_id=pid`));
 let capture=body(operations?'client_operation_publication':'client_report_snapshots','public.sbuild_capture_client_report_week');
 capture=edit(capture,'from public.sbuild_work_reports r','from sbuild_private.final_work_prices r');
 capture=edit(capture,"where r.status = 'owner_approved' and r.work_date","where r.work_date");
 parts.push(edit(capture,'where coalesce(totals.unpriced, 0) = 0',`where coalesce(totals.unpriced, 0) = 0
    and not exists(select from sbuild_private.unfinished_work q where q.project_id=p.id
      and q.work_date between week_start_date and week_end_date)`));
 if(operations){
   const operation=name=>body('client_operation_project_scope','public.sbuild_'+name+'_client_operation');
   parts.push(edit(operation('close'),'and r.client_rate >= 0',`and exists(select from sbuild_private.final_work_prices f
        where f.id=r.id and f.client_rate is not null) and r.client_rate >= 0`));
   parts.push(edit(operation('publish'),'  insert into sbuild_private.client_operation_publications',`
  if exists(select from sbuild_private.client_operation_publications where operation_id=operation) then return false; end if;
  if not exists(select from sbuild_private.client_operation_components where operation_id=operation)
    or exists(select from sbuild_private.client_operation_components c
      left join sbuild_private.final_work_prices f on f.id=c.report_id and f.project_id=target_project
      where c.operation_id=operation and f.client_rate is null)
    or exists(select from sbuild_private.unfinished_work q where q.project_id=target_project
      and q.work_date between start_day and end_day)
    or exists(select from sbuild_private.final_work_prices f where f.project_id=target_project
      and f.work_date between start_day and end_day and f.client_rate is null)
  then raise check_violation using message='Unpriced client work'; end if;
  insert into sbuild_private.client_operation_publications`));
 }
 return 'begin;\n'+parts.join('\n')+'\ncommit;\n';
}

// Final overlay requires both the brigade and operation chains.
export function financeCycleCandidate(){
 return cycle(financeCandidate(),true);
}
function cycle(base,disposable){
 const issue=body('submitted_report_issue','public.sbuild_submit_work_report_with_issue');
 const route=edit(issue,' reports:=',`
 if exists(select from jsonb_array_elements(p_measures) x where x->>'worker_rate' is null or x->>'client_rate' is null)
 then return public.sbuild_submit_work_volumes_once(p_project_id,p_submission_id,p_zone_id,p_work_date,p_measures,p_issue); end if;
 reports:=`);
 const checked=edit(base,'begin;\n',`begin;
 -- CREATE OR REPLACE must not silently introduce a public function with default ACLs.
 do $$ declare signature text;
 begin
  ${disposable?"if current_database()<>'sbuild_pricing_test' then raise exception 'Disposable pricing database only'; end if;":''}
  foreach signature in array array[
   'public.sbuild_set_customer_snapshot_access(uuid,date,uuid,boolean)',
   'sbuild_private.worker_production_finance(uuid,date,date)',
   'public.sbuild_submit_work_reports_once(uuid,uuid,uuid,date,jsonb)',
   'sbuild_private.base_work_week_totals(uuid,date,uuid)',
   'public.sbuild_capture_client_report_week(date,uuid,text)',
   'public.sbuild_close_client_operation(uuid,uuid,uuid,text,numeric,text,uuid[])',
   'public.sbuild_publish_client_operation(uuid,date,date)',
   'public.sbuild_submit_work_report_with_issue(uuid,uuid,uuid,date,jsonb,jsonb)'
  ] loop
   if to_regprocedure(signature) is null then raise exception 'Missing finance prerequisite %',signature; end if;
  end loop;
 end $$;
`);
 const sql=edit(checked,"'rate',client_rate,'quantity',quantity",`
 'rate',client_rate,'quantity',quantity,'description',description,'unit',unit,'work_date',work_date,
 'published',exists(select from sbuild_private.client_operation_components cc
 join sbuild_private.client_operation_publications cp using(operation_id)
 where cc.report_id=final_work_prices.id)`);
 return edit(sql,'\ncommit;', '\n'+route+'\n'+read('docs/drafts/finance-cycle.sql')+'\ncommit;');
}

// Install once after the canonical chain. Compare server bodies before any
// replacements, including the overrides that supersede the base publication API.
export function financeMigration(){
 const sources=[
  ['customer_snapshot_access','public.sbuild_set_customer_snapshot_access(uuid,date,uuid,boolean)'],
  ['worker_production_finance','sbuild_private.worker_production_finance(uuid,date,date)'],
  ['work_report_submit_once','public.sbuild_submit_work_reports_once(uuid,uuid,uuid,date,jsonb)'],
  ['brigade_pay','sbuild_private.base_work_week_totals(uuid,date,uuid)'],
  ['client_operation_publication','public.sbuild_capture_client_report_week(date,uuid,text)'],
  ['client_operation_project_scope','public.sbuild_close_client_operation(uuid,uuid,uuid,text,numeric,text,uuid[])'],
  ['client_operation_project_scope','public.sbuild_publish_client_operation(uuid,date,date)'],
  ['submitted_report_issue','public.sbuild_submit_work_report_with_issue(uuid,uuid,uuid,date,jsonb,jsonb)'],
  ['work_report_returns','sbuild_private.enforce_work_report_return()'],
  ['submitted_report_issue','public.sbuild_register_submitted_report_issue(uuid,uuid,jsonb)'],
  ['work_report_submit_once','sbuild_private.capture_work_report_receipt()'],
  ['work_report_history','sbuild_private.record_work_report_history()']
 ];
 const guards=sources.map(([file,signature])=>{
  const source=body(file,signature.split('(')[0]).split('$$')[1];
  const hash=createHash('sha256').update(source).digest('hex');
  return `if not exists(select from pg_proc where oid=to_regprocedure('${signature}')
    and encode(sha256(convert_to(prosrc,'UTF8')),'hex')='${hash}')
    then raise exception 'Absent or changed canonical function ${signature}'; end if;`;
 }).join('\n');
 const pricing=read('docs/drafts/finance-pricing.sql').split('-- A whole submission is held together.');
 if(pricing.length!==2)throw Error('Pricing boundary changed');
 const preflight='do $bodies$ begin\n'+guards+'\nend $bodies$;\n'+read('docs/drafts/finance-preflight.sql');
 const sql=cycle(assemble({},preflight+'-- A whole submission is held together.'+pricing[1]),false);
 const result=edit(sql.replace('Part of the disposable pricing transaction.', 'Finance integration.'),'\ncommit;', '\n'+read('docs/drafts/finance-attachments.sql')+"\nnotify pgrst,'reload schema';\ncommit;");
 if(/current_database\(|\bdrop\s+(table|function|trigger|schema|policy|view|column)\b|update\s+public\.sbuild_work_reports\s+set/i.test(result))throw Error('Unexpected deployment statement');
 return result;
}
