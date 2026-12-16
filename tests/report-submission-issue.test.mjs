import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReportSubmission } from '../modules/report-submission.js';

const actor='10000000-0000-4000-8000-000000000101', projectId='10000000-0000-4000-8000-000000000102';
const reportId='10000000-0000-4000-8000-000000000103';
const rows=[{project_id:projectId,worker_id:actor,zone_id:null,work_date:'2026-01-02',description:'QA',unit:'м²',quantity:4,worker_rate:null,client_rate:null}];
const ticket={saved:null};
const issue={title:'Дефект',description:'Лише після подання'};

function fixture(version, reply) {
 const map=new Map(), calls=[], states=[], acknowledgements=[];
 const storage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};
 const sb={ async rpc(name,args) {
   if(name==='sbuild_work_report_submission_version') return version;
   calls.push({name,args:structuredClone(args)});
   return reply(calls.length);
 }};
 return { calls, states, map, acknowledgements,
   submission:createReportSubmission({sb,storage,getScope:()=>({actor,projectId}),isOnline:()=>true,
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
