import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountMaterialShipments } from '../modules/material-shipment-ui.js';

test('a second shipment submit cannot invalidate acknowledgement of the dispatched operation', async t => {
  class Element {
    children = []; dataset = {}; value = ''; open = false; disabled = false;
    constructor(tag) { this.tag=tag; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren() { this.children=[]; }
    setAttribute() {}
  }
  const doc={createElement:tag=>new Element(tag)};
  const row=new Element('article'); row.ownerDocument=doc;
  const oldOption=globalThis.Option;
  globalThis.Option=class extends Element { constructor(text,value){super('option');this.textContent=text;this.value=value;} };
  t.after(()=>{globalThis.Option=oldOption;});
  let acknowledge, confirmed=0;
  const writes=[];
  const db={
    from:()=>({select(){return this;},eq(){return this;},order(){return this;},async limit(){return {data:[]};}}),
    rpc(name,payload){
      if(name==='sbuild_project_supplier_directory') return Promise.resolve({data:[]});
      writes.push({name,payload});
      return new Promise(resolve=>{acknowledge=()=>resolve({data:payload.p_id});});
    },
  };
  mountMaterialShipments(db,row,{project:'fixture-project',request:'fixture-request',canManage:true,isCurrent:()=>true,onChange:()=>{confirmed++;}});
  const panel=row.children[0], status=panel.children[1], list=panel.children[2], tick=()=>new Promise(resolve=>setImmediate(resolve));
  panel.open=true;panel.ontoggle();await tick();
  const form=list.children[0], supplier=form.children[1].children[1], date=form.children[2].children[1];
  supplier.value='Початкова тестова назва'; date.value='2026-12-17';
  const event={preventDefault(){}};
  form.onsubmit(event);
  supplier.value='Інша тестова назва';
  form.onsubmit(event);
  assert.equal(writes.length,1);
  assert.equal(writes[0].payload.p_supplier_name,'Початкова тестова назва');
  acknowledge();await tick();
  assert.equal(confirmed,1);
  assert.equal(status.textContent,'Доставку заплановано.');
});
