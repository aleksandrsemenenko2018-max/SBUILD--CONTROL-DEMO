import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {readOwnerWorkReportRates} from '../modules/work-report-rates.js';
import {summarizeProjectFinance} from '../modules/estimate-finance.js';

test('owner dashboard distinguishes an unconfirmed list of rates from an empty list and a recorded zero', async () => {
  const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
  const reader=app.split('\n').find(line=>line.includes('includeSource:true'));
  const calculate=app.split('\n').find(line=>line.includes('summarizeProjectFinance(approvedReports'));
  const show=app.split('\n').find(line=>line.startsWith('const money=n=>'));
  assert.match(reader,/readOwnerWorkReportRates.*includeSource:true.*\.catch\(\(\)=>null\)/u);
  assert.match(calculate,/summarizeProjectFinance\(approvedReports/u);
  const dashboard=Function('readOwnerWorkReportRates','summarizeProjectFinance',show+`
    return async db => {
      const source=await readOwnerWorkReportRates(db,()=>true,{projectId:'project-a',includeSource:true}).catch(()=>null);
      const totals=summarizeProjectFinance(source?.rows??null,0,[]);
      return [money(totals.laborCost),money(totals.revenue)];
    };
  `)(readOwnerWorkReportRates,summarizeProjectFinance);
  const db=data=>({ rpc:async(name,args,options)=>{
    assert.equal(name,'sbuild_owner_work_report_rates');
    assert.equal(args.p_project_id,'project-a');
    assert.deepEqual(options,{get:true});
    return {data,error:null};
  } });
  assert.deepEqual(await dashboard(db(null)),['Недоступно','Недоступно']);
  assert.deepEqual(await dashboard(db([])),['0,00 грн','0,00 грн']);
  assert.deepEqual(await dashboard(db([{status:'owner_approved',quantity:1,worker_rate:'0',client_rate:null}])),
    ['0,00 грн','Недоступно']);
  assert.deepEqual(await readOwnerWorkReportRates(db(null),()=>true,{projectId:'project-a'}),[]);
});
