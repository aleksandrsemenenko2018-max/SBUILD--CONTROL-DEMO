import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedRate,clientDraftWork,reportReady} from '../modules/financial-readiness.js';
import {buildClientReport,reportWeek,clientReportCsv,clientReportXlsxRows,renderClientReport} from '../modules/client-report.js';
import {createReportSubmission} from '../modules/report-submission.js';
test('pricing gate • independent worker/client states, mixed projection and guarded print',()=>{
 const known={id:'p',work_date:'2024-01-01',status:'owner_approved',client_rate:'2.01',worker_rate:9955,quantity:0.5};
 const zero={...known,id:'z',client_rate:0,worker_rate:0};
 for(const side of ['client','worker']){
   for(const rate of [null,undefined,'',' ',false,NaN,-1,Infinity,0,'0'])assert.equal(approvedRate({...known,[side+'_rate']:rate},side),null);
   assert.equal(approvedRate({...known,[side+'_price_status']:'proposed'},side),null);
   assert.equal(approvedRate({...zero,[side+'_price_status']:'approved'},side),0);
 }
 const draft=pending=>buildClientReport('Demo',reportWeek(known.work_date),
   clientDraftWork([known,zero],{reviewedPrices:[{id:'p',rate:2.01,quantity:0.5},{id:'z',rate:0,quantity:0.5}],pending}),[]);
 assert.throws(()=>clientDraftWork([known],{reviewedPrices:[],pending:[]}),/змінився/);
 const closed=draft([]);
 assert.equal(closed.knownTotal,101);
 assert.equal(reportReady(closed),true);
 assert.match(clientReportCsv(closed),/"0.00"/);
 const mixed=draft([{...known,id:'v',client_rate:null}]);
 assert.equal(mixed.unpricedCount,1);
 assert.doesNotMatch(JSON.stringify(mixed),/worker_rate|9955/);
 assert.throws(()=>renderClientReport(null,mixed,undefined,undefined,'uk',{workTable:true}),/Чернетка/);
 for(const fn of [clientReportCsv,clientReportXlsxRows])assert.throws(()=>fn({...mixed,unpricedCount:0}),/Чернетка/);
});
test('pricing gate • missing price goes to volume queue, lost response reuses one key',async()=>{
 const map=new Map(), calls=[],acks=[];
 const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const actor=crypto.randomUUID(),projectId=crypto.randomUUID();
 const submit=createReportSubmission({stageUnpriced:true,storage,getScope:()=>({actor,projectId}),isOnline:()=>true,
   onState:()=>{},onAcknowledged:x=>acks.push(x),
   sb:{rpc:async(name,args)=>{
    if(name.endsWith('_version'))return {data:1};
    calls.push([name,structuredClone(args)]);
    return calls.length===1?{error:{message:'lost'}}:{data:[crypto.randomUUID()]};
   }}});
 await submit.submit([{project_id:projectId,worker_id:actor,description:'m',unit:'m',work_date:'2024-01-01',quantity:3,client_rate:null,worker_rate:0}],{saved:null});
 await submit.retry();
 assert.equal(calls[0][0],'sbuild_submit_work_volumes_once');
 assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0][1].p_measures[0].client_rate,null);
 assert.equal(acks.length,1);assert.equal(acks[0].volumeOnly,true);assert.equal(map.size,0);
});
