import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountMaterialEstimateLink } from '../modules/material-estimate-link.js';

async function verifyMaterialWarningRefresh(mount,assert) {
  const make=(tag, doc)=>({tag,ownerDocument:doc,dataset:{},open:false,textContent:'',children:[],
    append(...children){this.children.push(...children);},replaceChildren(){this.children=[];},
    setAttribute(k,v){this[k]=v;}});
  const doc={createElement(tag){return make(tag,doc);}};
  const row=make('article',doc);
  const calls=[];
  const reply=(quantity,level)=>({data:[{planned_quantity:'10',consumed_quantity:quantity,unit:'кг',level}]});
  let latest=reply('9','near');
  const db={from(name){
    const q={select(){return q;},eq(){return q;},order(){return q;},limit(){return Promise.resolve({data:[]});},
      maybeSingle(){return Promise.resolve({data:{estimate_item_id:'approved'}});}};
    return q;
  },async rpc(name,args,opts){
    calls.push([name,args,opts]);
    return latest;
  }};
  mount(db,row,{project:'a',request:'request-1',isCurrent:()=>true});
  const panel=row.children[0];
  panel.open=true;panel.ontoggle();
  for(let i=0;i<8;i++)await Promise.resolve();
  const result=panel.children[2];
  const warning=result.children.find(x=>x.role==='status')??result.children.find(x=>x.textContent.includes('90%'));
  assert.match(warning.textContent,/90%/u);
  const button=result.children.find(x=>x.textContent==='Оновити підтверджене використання');
  assert.ok(button,'same-panel refresh must be present');
  latest=reply('8','normal');
  await button.onclick();
  assert.doesNotMatch(warning.textContent,/90%/u);
  assert.match(warning.textContent,/8 \/ 10 кг/u);
  latest={data:[]};
  await button.onclick();
  assert.match(warning.textContent,/не підтверджено/u);
  assert.equal(panel.open,true);
  assert.deepEqual(calls,Array.from({length:3},()=>[
    'sbuild_material_estimate_consumption_warning',{p_project_id:'a',p_request_id:'request-1'},{get:true},
  ]));
}

test('material estimate warning can refresh confirmed usage without closing the selected request',async()=>{
  await verifyMaterialWarningRefresh(mountMaterialEstimateLink,assert);
});
