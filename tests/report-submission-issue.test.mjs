import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReportSubmission } from '../modules/report-submission.js';

const actor='10000000-0000-4000-8000-000000000101', projectId='10000000-0000-4000-8000-000000000102';
const reportId='10000000-0000-4000-8000-000000000103';
const rows=[{project_id:projectId,worker_id:actor,zone_id:null,work_date:'2026-01-02',description:'QA',unit:'м²',quantity:4,worker_rate:null,client_rate:null}];
const ticket={saved:null};
const issue={title:'Дефект',description:'Лише після подання'};

function fixture(version, reply, isOnline=()=>true) {
 const map=new Map(), calls=[], states=[], acknowledgements=[];
 const storage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};
 const sb={ async rpc(name,args) {
   if(name==='sbuild_work_report_submission_version') return typeof version === "function" ? version() : version;
   calls.push({name,args:structuredClone(args)});
   return reply(calls.length);
 }};
 return { calls, states, map, acknowledgements,
   submission:createReportSubmission({sb,storage,getScope:()=>({actor,projectId}),isOnline,
    onState:s=>states.push(s),onAcknowledged:x=>acknowledgements.push(x)}) };
}

test('a lost issue + report response preserves both under the same retry key',async()=>{
 const flow=fixture({data:1},attempt=> attempt===1 ? {error:{message:'lost response'}} : {data:[reportId]});
 await flow.submission.submit(rows,ticket,issue);
 assert.equal(flow.map.size,1);
 assert.deepEqual(flow.acknowledgements,[]);
 await flow.submission.retry();
 assert.equal(flow.calls[0].name,'sbuild_submit_work_report_with_issue');
 assert.deepEqual(flow.calls[0].args.p_issue,issue);
 assert.deepEqual(flow.calls[1],flow.calls[0]);
 assert.equal(flow.map.size,0);
 assert.equal(flow.acknowledgements.length,1);
});

test('legacy server never submits a report while discarding its issue',async()=>{
 const flow=fixture({error:{code:'PGRST202'}},()=>{throw Error('Unexpected write');});
 assert.equal(await flow.submission.submit(rows,ticket,issue),undefined);
 assert.equal(flow.calls.length,0);
 assert.equal(flow.map.size,0);
 assert.match(flow.states.at(-1).message,/Чернетку не надіслано/u);
 assert.deepEqual(await flow.submission.submit(rows,ticket),{legacy:true});
});

test('normal reports still use their original atomic route',async()=>{
 const flow=fixture({data:1},()=>({data:[reportId]}));
 await flow.submission.submit(rows,ticket);
 assert.equal(flow.calls[0].name,'sbuild_submit_work_reports_once');
 assert.equal('p_issue' in flow.calls[0].args,false);
 assert.equal(flow.acknowledgements.length,1);
});

test('going offline during the capability probe preserves the submitted report for reconnect',async()=>{
 let online=true, finishProbe;
 const probe=new Promise(resolve=>{finishProbe=resolve;});
 const flow=fixture(()=>probe,()=>({data:[reportId]}),()=>online);
 const submitting=flow.submission.submit(rows,ticket,issue);
 online=false;
 finishProbe({error:{message:'network disconnected'}});
 await submitting;
 assert.equal(flow.calls.length,0);
 assert.equal(flow.map.size,1);
 const saved=JSON.parse([...flow.map.values()][0]).args;
 assert.match(flow.states.at(-1).message,/після відновлення зв’язку/u);
 online=true;
 await flow.submission.retry();
 assert.deepEqual(flow.calls,[{name:'sbuild_submit_work_report_with_issue',args:saved}]);
 assert.equal(flow.acknowledgements.length,1);
 assert.equal(flow.map.size,0);
});

test('an unreachable capability probe preserves explicit submission while the browser is still online',async()=>{
 const flow=fixture({error:{message:'Failed to fetch'},status:0},()=>({data:[reportId]}));
 await flow.submission.submit(rows,ticket,issue);
 assert.deepEqual(flow.calls,[]);
 assert.equal(flow.map.size,1);
 const saved=JSON.parse([...flow.map.values()][0]).args;
 assert.equal(flow.states.at(-1).messageKey,'reportSubmit.retry');
 assert.equal(flow.states.at(-1).pending,true);
 await flow.submission.retry();
 assert.deepEqual(flow.calls,[{name:'sbuild_submit_work_report_with_issue',args:saved}]);
 assert.deepEqual(saved.p_issue,issue);
 assert.equal(flow.acknowledgements.length,1);
 assert.equal(flow.map.size,0);
});

test('an exact server acknowledgement survives temporary browser cleanup failure without replay',async()=>{
 const saved=new Map(),calls=[],states=[],acknowledged=[];
 let failCleanup=true, failMark=false, competing;
 const storage={getItem:key=>saved.get(key)??null,setItem(key,value){if(failMark&&JSON.parse(value).serverConfirmed)throw Error('mark unavailable');saved.set(key,value);},
  removeItem(key){if(competing)saved.set(key,competing);if(failCleanup)throw Error('cleanup unavailable');saved.delete(key);}};
 const options={storage,getScope:()=>({actor,projectId}),isOnline:()=>true,onState:value=>states.push(value),
  onAcknowledged:value=>acknowledged.push(value),
  sb:{async rpc(name,args){if(name==='sbuild_work_report_submission_version')return {data:1};
   calls.push(args);return {data:[reportId]};}}};
 const submission=createReportSubmission(options);
 await submission.submit(rows,ticket,issue);
 assert.equal(acknowledged.length,1);
 assert.equal(states.at(-1).messageKey,'reportSubmit.cleanupPending');
 assert.equal(states.at(-1).pending,true);
 const raw=[...saved.values()][0];
 const edited=rows.map(row=>({...row,description:'Нова правка'}));
 submission.sync();
 await submission.submit(edited,{saved:'newer draft'},issue);
 await submission.retry();
 assert.equal(states.at(-1).messageKey,'reportSubmit.cleanupPending');
 assert.equal(calls.length,1);
 assert.equal([...saved.values()][0],raw);
 assert.equal(edited[0].description,'Нова правка');
 const fresh=createReportSubmission(options);
 fresh.sync();
 assert.equal(states.at(-1).messageKey,'reportSubmit.cleanupPending');
 assert.equal(JSON.parse(raw).serverConfirmed,true);
 await fresh.retry();
 assert.equal(calls.length,1);
 failCleanup=false;
 await fresh.retry();
 assert.equal(states.at(-1).messageKey,'reportSubmit.confirmed');
 assert.equal(saved.size,0);
 assert.equal(calls.length,1);
 assert.equal(acknowledged.length,1);
 assert.equal(calls[0].p_submission_id,JSON.parse(raw).args.p_submission_id);

 failCleanup=true;failMark=true;
 const bothFail=createReportSubmission(options);
 await bothFail.submit(rows,ticket,issue);
 const unmarked=[...saved.values()][0];
 assert.equal(JSON.parse(unmarked).serverConfirmed,undefined);
 assert.equal(states.at(-1).messageKey,'reportSubmit.cleanupPending');
 await bothFail.retry();
 assert.equal(calls.length,2);
 const recovered=createReportSubmission(options);
 recovered.sync();
 assert.equal(states.at(-1).messageKey,'reportSubmit.pending');
 failCleanup=false;
 await recovered.retry();
 assert.equal(calls.length,3);
 assert.equal(calls[2].p_submission_id,JSON.parse(unmarked).args.p_submission_id);
 assert.equal(saved.size,0);

 failCleanup=true;failMark=false;
 competing=JSON.stringify({args:{...calls[2],p_submission_id:'10000000-0000-4000-8000-000000000198'},draftSaved:'newer'});
 const competingFlow=createReportSubmission(options);
 await competingFlow.submit(rows,ticket,issue);
 assert.equal([...saved.values()][0],competing);
 await competingFlow.retry();
 assert.equal([...saved.values()][0],competing);
 assert.equal(calls.length,4);
});
