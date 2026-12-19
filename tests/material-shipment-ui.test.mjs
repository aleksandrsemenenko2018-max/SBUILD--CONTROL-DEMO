import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountMaterialShipments } from '../modules/material-shipment-ui.js';

test('a confirmed shipment update keeps keyboard focus in the same section when its row is rebuilt', async () => {
  let doc;
  class Element {
    constructor(tag) { this.tag=tag; this.children=[]; this.dataset={}; }
    append(...children) { this.children.push(...children); }
    setAttribute() {}
    contains(el) { return this===el || this.children.some(ch=>ch.contains?.(el)); }
    replaceChildren() {
      if (doc.activeElement && this.contains(doc.activeElement)) doc.activeElement=null;
      this.children=[];
    }
    focus() { doc.activeElement=this; }
  }
  doc={createElement:tag=>new Element(tag),activeElement:null};
  const root=new Element('div');
  root.ownerDocument=doc;
  const option=globalThis.Option;
  globalThis.Option=class extends Element {
    constructor(label,value){super('option');this.value=value;this.textContent=label;}
  };
  const states=Array.from({length:50},(_,index)=>({id:'shipment-'+index,status:'planned',revision:1,
    supplier_name:'Synthetic',delivery_on:'2026-12-17',priority:'standard'}));
  const flush=async()=>{for(let index=0;index<40;index++)await Promise.resolve();};
  const operations=[];
  let confirm;
  const db={
    from(){
      const query={select(){return query;},eq(){return query;},order(){return query;},
        limit(){return Promise.resolve({data:states.map(row=>({...row}))});}};
      return query;
    },
    rpc(name,args){
      if(name==='sbuild_project_supplier_directory')return Promise.resolve({data:[]});
      assert.equal(name,'sbuild_advance_material_shipment');
      operations.push(args);
      return new Promise(resolve=>{confirm=()=>{
        const row=states.find(item=>item.id===args.p_id);
        row.status=args.p_status;row.revision++;
        resolve({data:row.revision});
      };});
    },
  };
  try{
    mountMaterialShipments(db,root,{project:'P',request:'R',canManage:true,isCurrent:()=>true});
    const section=root.children[0], [summary,status,list]=section.children;
    section.open=true;
    section.ontoggle();
    await flush();
    const button=list.children[49].children[1];
    button.focus();
    button.onclick();
    confirm();
    await flush();
    assert.equal(doc.activeElement,summary);
    assert.match(status.textContent,/\S/);
    assert.equal(states[49].status,'in_transit');
    assert.equal(states[48].status,'planned');
    assert.deepEqual(operations[0],{p_id:'shipment-49',p_expected_revision:1,p_status:'in_transit'});
    const next=list.children[49].children[1], elsewhere=new Element('button');
    next.focus();
    next.onclick();
    elsewhere.focus();
    confirm();
    await flush();
    assert.equal(doc.activeElement,elsewhere);
    assert.equal(states[49].status,'delivered');
    assert.equal(states[48].status,'planned');
    assert.deepEqual(operations[1],{p_id:'shipment-49',p_expected_revision:2,p_status:'delivered'});
    assert.equal(operations.length,2);
  }finally{
    if(option===undefined)delete globalThis.Option;else globalThis.Option=option;
  }
});
