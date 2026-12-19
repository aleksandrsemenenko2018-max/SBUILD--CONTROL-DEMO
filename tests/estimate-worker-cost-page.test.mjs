import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountEstimateWorkerCosts } from '../modules/estimate-worker-cost-comparison.js';

test('a repeated plan-versus-actual page cannot display the same estimate row twice', async () => {
  const status={}, next={}, region={addEventListener(){}};
  const table={
    rows:[], replaceChildren(){this.rows=[];},
    insertRow(){const row={cells:[],insertCell(){const cell={};this.cells.push(cell);return cell;}};this.rows.push(row);return row;}
  };
  const panel={querySelector(key){return {'[role=status]':status,tbody:table,'[data-estimate-cost-next]':next,'[data-estimate-cost-region]':region}[key];}};
  const row=i=>({estimate_item_id:'10000000-0000-4000-8000-'+String(i).padStart(12,'0'),currency:'UAH',
    planned_worker_cents:'1000',actual_worker_cents:'1200',actual_incomplete:false,planned_quantity:5,actual_quantity:6,
    unit:'м²',description:'Синтетичний рядок '+i});
  const first=Array.from({length:50},(_,index)=>row(index+1));
  const replies=[first,[row(50)],[row(51)]];
  const calls=[];
  const sb={async rpc(_,payload){calls.push(structuredClone(payload));return {data:replies.shift()};}};
  mountEstimateWorkerCosts(sb,panel).setScope('actor','test-project');
  panel.open=true;panel.ontoggle();
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  await tick();
  assert.equal(table.rows.length,50);
  next.onclick();await tick();
  assert.equal(table.rows.length,50);
  assert.match(status.textContent,/Не вдалося отримати план і факт/);
  assert.equal(next.hidden,false);
  next.onclick();await tick();
  assert.equal(table.rows.length,51);
  assert.equal(table.rows.at(-1).cells[0].textContent,row(51).description);
  assert.equal(calls[1].p_after_id,row(50).estimate_item_id);
  assert.deepEqual(calls[2],calls[1]);
});
