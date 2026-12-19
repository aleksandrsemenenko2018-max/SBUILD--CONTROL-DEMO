import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../app.html',import.meta.url),'utf8');

async function scenario(app, eq) {
  const start=app.indexOf('function appendWorkReportReturnControls(');
  const controls=app.slice(start, app.indexOf('\nimport ', start));
  const listStart=app.indexOf('async function loadReports(){');
  const list=app.slice(listStart, app.indexOf('\nfunction updateDashboard()', listStart));
  const status={};
  const calls=[];
  let fail=false;
  const db={
    rpc:async (name,args)=>{calls.push([name,args]);return fail?{error:new Error('network')}:{data:true};},
    from:()=>({select:()=>({order:()=>({limit:async()=>({error:new Error('list unavailable')})})})})
  };
  const node=()=>({children:[],disabled:false,append(child){this.children.push(child);}});
  const doc={createElement:node};
  const i18n={setText:(element,key)=>{element.textContent=key;},translate:key=>key};
  const mount=new Function('user','authEpoch','sb','document','i18n','$','prompt','reportDelegation','err',
    controls+'\n'+list+'\nreturn appendWorkReportReturnControls;')(
      {id:'worker'},1,db,doc,i18n,()=>status,(_message,value)=>value,{sync(){}},()=>{});
  const returned={id:'r1',worker_id:'worker',status:'returned',return_reason:'Check the quantity',
    description:'Test draft',quantity:2};
  const row=node();
  mount(row,returned,false);
  const action=row.children.at(-1);
  await action.onclick();
  eq(calls.length,1);
  eq(action.disabled,true);
  eq(action.textContent,'reportReview.resubmitted');
  eq(status.textContent,'reportSubmit.refresh');
  await action.onclick();
  eq(calls.length,1);
  eq(calls[0][0],'sbuild_resubmit_work_report');
  eq(calls[0][1].p_report_id,'r1');

  const reloaded=node();
  mount(reloaded,returned,false);
  const nextAction=reloaded.children.at(-1);
  eq(nextAction.textContent,'reportReview.correctButton');
  fail=true;
  await nextAction.onclick();
  eq(nextAction.disabled,false);
  eq(nextAction.textContent,'reportReview.correctButton');
  eq(status.textContent,'reportReview.failure');
}

test('confirmed correction is not offered again on an old returned card when the list GET fails', () => scenario(app,assert.equal));
