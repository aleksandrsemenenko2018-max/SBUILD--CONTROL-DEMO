import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountMaterialShipments} from '../modules/material-shipment-ui.js';

test('same shipment panel can retry its exact manual draft after a failed read', async t => {
  class Element {
    children = []; dataset = {}; value = ''; open = false;
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(){this.children=[];}
    setAttribute(){}
  }
  const row=new Element();
  row.ownerDocument={createElement:()=>new Element()};
  const oldOption=globalThis.Option;
  globalThis.Option=class extends Element { constructor(_text,value){super();this.value=value;} };
  t.after(()=>{globalThis.Option=oldOption;});
  const writes=[], stored=new Set();
  let offline=false;
  const db={
    from:()=>({select(){return this;},eq(){return this;},order(){return this;},
      async limit(){return offline?{error:Error('offline')}:{data:[]};}}),
    async rpc(name,payload){
      if(name==='sbuild_project_supplier_directory')return {data:[]};
      writes.push(payload);
      stored.add(payload.p_id);
      return writes.length===1?{error:Error('lost response')}:{data:payload.p_id};
    }
  };
  let scope='p';
  mountMaterialShipments(db,row,{project:'p',request:'r',canManage:true,isCurrent:()=>scope==='p'});
  const panel=row.children[0],list=panel.children[2];
  const tick=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
  const toggle=async open=>{panel.open=open;panel.ontoggle();await tick();};
  const controls=()=>[1,2,3].map(i=>list.children[0].children[i].children[1]);
  await toggle(true);
  const entered=['Supplier QA','2026-12-17','urgent'];
  controls().forEach((node,i)=>{node.value=entered[i];});
  const event={preventDefault(){}};
  list.children[0].onsubmit(event);await tick();
  await toggle(false);offline=true;await toggle(true);
  assert.equal(list.children.length,0);
  await toggle(false);
  offline=false;scope='another-project';
  const newerRow=new Element();
  newerRow.ownerDocument=row.ownerDocument;
  mountMaterialShipments(db,newerRow,{project:scope,request:'another-request',canManage:true,
    isCurrent:()=>scope==='another-project'});
  const newerPanel=newerRow.children[0];
  newerPanel.open=true;newerPanel.ontoggle();await tick();
  const newerForm=newerPanel.children[2].children[0];
  assert.deepEqual([1,2,3].map(i=>newerForm.children[i].children[1].value),['','','']);
  await toggle(true);
  assert.equal(list.children.length,0);
  assert.equal(writes.length,1);
  await toggle(false);scope='p';await toggle(true);
  assert.deepEqual(controls().map(node=>node.value),entered);
  assert.equal(writes.length,1);
  list.children[0].onsubmit(event);await tick();
  assert.deepEqual(writes[1],writes[0]);
  assert.equal(stored.size,1);
});
