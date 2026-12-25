// Build a disposable overlay from the reviewed bodies. Fail if those inputs drift.
// No DDL for historical triggers, grants, policies or original report columns.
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
export function financeCandidate({brigade=true,operations=true}={}){
 const parts=[read('docs/drafts/finance-pricing.sql')];
 const share=body('customer_snapshot_access','public.sbuild_set_customer_snapshot_access');
 parts.push(edit(share,'  if p_allowed and not exists (',`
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
      select v.actor,v.quantity,v.unit,null::numeric,v.project_id,v.work_date from sbuild_private.volume_price_state v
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
    select actor,quantity,null::numeric,project_id,work_date from sbuild_private.volume_price_state
  ) report where report.project_id=pid`));
 let capture=body(operations?'client_operation_publication':'client_report_snapshots','public.sbuild_capture_client_report_week');
 capture=edit(capture,'from public.sbuild_work_reports r','from sbuild_private.final_work_prices r');
 capture=edit(capture,"where r.status = 'owner_approved' and r.work_date","where r.work_date");
 parts.push(edit(capture,'where coalesce(totals.unpriced, 0) = 0',`where coalesce(totals.unpriced, 0) = 0
    and not exists(select from sbuild_private.price_queue q where q.project_id=p.id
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
    or exists(select from sbuild_private.price_queue q where q.project_id=target_project
      and q.work_date between start_day and end_day)
    or exists(select from sbuild_private.final_work_prices f where f.project_id=target_project
      and f.work_date between start_day and end_day and f.client_rate is null)
  then raise check_violation using message='Unpriced client work'; end if;
  insert into sbuild_private.client_operation_publications`));
 }
 return 'begin;\n'+parts.join('\n')+'\ncommit;\n';
}
