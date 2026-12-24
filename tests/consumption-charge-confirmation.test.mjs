import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountConsumptionClientCharge } from '../modules/consumption-client-charge.js';

test('one charge confirmation cannot be submitted again in flight or disavowed by a failed read',async t=>{
 const oldOption=globalThis.Option;
 globalThis.Option=class{};
 t.after(()=>{globalThis.Option=oldOption;});
 const source={value:'',replaceChildren(){this.value='';},append(){}};
 const price={value:'2,35'}, confirmed={checked:true};
 const create={}, lookup={}, status={}, margin={}, result={};
 const form={elements:{source,price,confirmed},querySelector:()=>create,reset(){source.value='';confirmed.checked=false;}};
 const panel={open:true,querySelector:key=>({
   form,'[data-consumption-charge-status]':status,'[data-consumption-margin]':result,
   '[data-consumption-candidates]':lookup,'[data-consumption-margin-load]':margin,
 })[key]};
 const writes=[];
 const lines=[{actor_id:'worker-a',operation_id:'row-a'},{actor_id:'worker-b',operation_id:'row-b'}].map(row=>({
    ...row,charge_date:'2026-12-15',zone_label:'синтетична зона',material:'суміш',quantity:'3',unit:'кг',
 }));
 let acknowledge;
 const db={rpc(name,payload){
   if(name==='sbuild_consumption_charge_candidates')return Promise.resolve({data:lines});
   assert.equal(name,'sbuild_confirm_consumption_client_charge');
   writes.push(payload);
   return new Promise(resolve=>{acknowledge=()=>resolve({data:payload.p_charge_id});});
 }};
 mountConsumptionClientCharge(db,panel,()=>({actor:'owner',project:'test',start:'2026-12-14',end:'2026-12-20'}),
   async()=>{throw Error('Read unavailable after confirmation');});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 lookup.onclick();await tick();
 source.value='0';source.onchange();
 const event={preventDefault(){}};
 const first=form.onsubmit(event);
 source.value='1';source.onchange();
 void form.onsubmit(event);
 assert.equal(writes.length,1);
 assert.equal(writes[0].p_operation_id,'row-a');
 assert.equal(writes[0].p_client_unit_price_cents,235);
 acknowledge();await first;
 assert.match(status.textContent,/Позицію з джерелом використання погоджено/u);
 assert.match(status.textContent,/Не вдалося оновити звіт/u);
 assert.doesNotMatch(status.textContent,/Позицію не підтверджено/u);
 assert.equal(writes.length,1);
});
