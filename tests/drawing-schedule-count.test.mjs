import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateCandidates } from '../modules/pdf-estimate.js';

test('abbreviated drawing count columns neither drop the multiplier nor default an unknown count to one',()=>{
 const h='Назва | Розрахунок | Довжина, мм | Ширина, мм';
 const row='Панелі | Площа прямокутника | 2000 | 1000';
 const pages=['Кільк.','К-ть','Qty.'].map((name,i)=>({page:i+4,lines:[h+' | '+name,row+' | 3',row+' | —']}));
 pages.push({page:7,lines:[h+' | Кількість | Qty.',row+' | 3 | 9']});
 pages.push({page:8,lines:[h,row]});
 const {candidates,references}=estimateCandidates(pages);
 assert.deepEqual(candidates.map(({page,quantity,unit})=>[page,quantity,unit]),
  [[4,6,'м²'],[5,6,'м²'],[6,6,'м²'],[8,2,'м²']]);
 assert.deepEqual(references.map(({page,reason})=>[page,reason]),[[4,'geometry'],[5,'geometry'],[6,'geometry'],[7,'geometry'],[7,'geometry']]);
 assert.ok(candidates.slice(0,3).every(item=>item.basis.description.includes('кількість 3')));
});
