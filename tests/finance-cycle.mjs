import test from 'node:test';
import assert from 'node:assert/strict';
import {withPendingVolumes,reviewFingerprint,clientDraftWork,reportReady} from '../modules/financial-readiness.js';
import {buildClientReport,buildPublishedClientReport,clientReportCsv,clientReportXlsxRows,reportWeek,renderClientReport} from '../modules/client-report.js';
import {clientReportOverviewXlsx} from '../modules/client-report-overview-xlsx.js';

const period=reportWeek('2026-11-23');
const row={id:'a',description:'Монтаж',work_date:period.start,quantity:1.5,unit:'м²',
 status:'owner_approved',client_rate:2.01,worker_rate:9234,worker_id:'internal'};
const review={pending:[],reviewedPrices:[{id:'a',rate:2.01,quantity:1.5,published:true}]};

test('Published operation plus an unfinished report cannot be issued in any format',()=>{
 const frozen=buildPublishedClientReport('Test',period,[{operation_id:'op',description:'Montage',quantity:1.5,unit:'m',subtotal:302}],[]);
 for(const changed of [
   {...review,pending:[{...row,id:'new'}]},
   {...review,reviewedPrices:[{...row,published:false,rate:2.01}]},
   {...review,reviewedPrices:[{...row,published:true,rate:null}]}
 ]){
   const draft=withPendingVolumes(frozen,changed);
   assert.equal(draft.unpricedCount,1);
   assert.match(JSON.stringify(draft),/Монтаж/);
   assert.doesNotMatch(JSON.stringify(draft),/9234|internal/);
   assert.throws(()=>renderClientReport(null,draft,undefined,undefined,'uk',{workTable:true}),/Чернетка/);
   for(const fn of [clientReportCsv,clientReportXlsxRows,clientReportOverviewXlsx])assert.throws(()=>fn(draft),/Чернетка/);
   assert.notEqual(reviewFingerprint(review),reviewFingerprint(changed));
 }
 assert.equal(withPendingVolumes(frozen,review),frozen);
 assert.ok(reportReady(frozen));
});

test('Decimal half cents agree with PG and internal fields stop at the projection',()=>{
 const rows=clientDraftWork([row],review);
 assert.doesNotMatch(JSON.stringify(rows),/worker|9234|internal/);
 for(const [quantity,client_rate,cents] of [[1.5,2.01,302],[0.005,1,1],[0.004,1,0],[0.125,0.04,1],[999999999,9999999999,null]]){
  const report=buildClientReport('Test',period,[{...rows[0],quantity,client_rate}],[]);
  assert.equal(report.groups[0][1][0].subtotal,cents);
  assert.equal(reportReady(report),cents!==null);
 }
});
