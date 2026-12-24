import assert from 'node:assert/strict';
import test from 'node:test';
import { mountEstimateFixedWorkerRate } from '../modules/estimate-fixed-worker-rate.js';

test('owner fixed-rate validation focuses the field to correct without submitting', async () => {
  let focused;
  const make = tag => ({tag, value:'', children:[], setAttribute(){},
    append(...nodes){this.children.push(...nodes);}, replaceChildren(){this.children.length=0;},
    checkValidity(){return this.value !== '-1';}, focus(){focused=this;}});
  const host=make('div');
  host.ownerDocument={createElement:make};
  const reads=[];
  let context={actor:'owner',role:'owner',project:'p',item:'i'};
  const controller=mountEstimateFixedWorkerRate({async rpc(name,args,options){
    reads.push([name,args,options]);return {data:null};
  }},host,()=>context,()=>assert.fail('no apply'));
  controller.sync();
  const panel=host.children[0];
  panel.open=true;panel.ontoggle();
  await new Promise(resolve=>setImmediate(resolve));
  const [,status,content]=panel.children;
  const [,amountLabel,reasonLabel,save]=content.children;
  const amount=amountLabel.children.find(node=>node.tag==='input'),reason=reasonLabel.children.find(node=>node.tag==='input');
  amount.value='-1';amount.valueAsNumber=-1;reason.value='Підстава QA';
  save.focus();await save.onclick();
  assert.equal(focused,amount);
  assert.equal(reason.value,'Підстава QA');
  amount.value='125.50';amount.valueAsNumber=125.5;reason.value='  ';
  save.focus();await save.onclick();
  assert.equal(focused,reason);
  assert.equal(amount.value,'125.50');
  assert.equal(status.textContent,'Вкажіть припустиму розцінку та її підставу.');
  context={...context,item:'another'};
  save.focus();await save.onclick();assert.equal(focused,save);
  assert.deepEqual(reads,[['sbuild_get_estimate_fixed_worker_rate',{p_project_id:'p',p_estimate_item_id:'i'},{get:true}]]);
});
