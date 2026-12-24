import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountChecklistAmbient } from '../modules/checklist-ambient.js';

test('unsaved ambient requirement setup stays with its original checklist step', async () => {
  const previousOption = Object.getOwnPropertyDescriptor(globalThis,'Option');
  Object.defineProperty(globalThis,'Option',{configurable:true,value:class {
    constructor(text,value) { this.text=text; this.value=value; }
  }});
  try {
    const node = tag => ({
      tag, children:[], listeners:{}, value:'', attrs:{},
      setAttribute(key,value) { this.attrs[key]=value; },
      addEventListener(key,handler) { this.listeners[key]=handler; },
      append(...children) { this.children.push(...children); },
      add(option) { if (!this.children.length) this.value=option.value; this.append(option); },
      replaceChildren(...children) { this.children=children; },
      get elements() { return Object.fromEntries(this.children.flatMap(child=>child.children??[])
        .filter(child=>child.name).map(child=>[child.name,child])); },
    });
    const reads=[];
    const db={
      from(table) {
        assert.equal(table,'sbuild_quality_ambient_rules');
        const scope={};
        const query={select:()=>query,eq(key,value) { scope[key]=value;return query; },
          maybeSingle:async()=>{reads.push(scope);return {data:null,error:null};}};
        return query;
      },
      rpc() { assert.fail('Changing a checklist step must not save any rule'); },
    };
    function mount(id) {
      const host=node('section'); host.ownerDocument={createElement:node};
      mountChecklistAmbient(db,host,{
        checklist:{id,status:'draft'}, items:[{text:'Крок A'},{text:'Крок B'}],
        canEdit:true,canManage:true,isCurrent:()=>true,
      });
      const panel=host.children[0]; panel.open=true;
      const chooser=panel.children[1].children.find(child=>child.tag==='select');
      const form=()=>panel.children[3].children.find(child=>child.tag==='form');
      return {panel,chooser,form};
    }
    const tick=()=>new Promise(resolve=>setImmediate(resolve));
    const c=mount('existing-checklist');
    c.panel.ontoggle(); await tick();
    const draft={min_c:'12.5',max_c:'18',min_rh:'30',max_rh:'60',project_reference:'QA: проєктна примітка'};
    for(const [key,value] of Object.entries(draft)) c.form().elements[key].value=value;
    c.form().listeners.input?.();
    c.chooser.value='2'; c.chooser.onchange(); await tick();
    for(const key of Object.keys(draft)) assert.equal(c.form().elements[key].value,'');
    c.chooser.value='1'; c.chooser.onchange(); await tick();
    for(const [key,value] of Object.entries(draft)) assert.equal(c.form().elements[key].value,value);
    const other=mount('other-checklist');
    other.panel.ontoggle(); await tick();
    assert.equal(other.form().elements.project_reference.value,'');
    assert.deepEqual(reads.map(row=>[row.checklist_id,row.step_number]),[
      ['existing-checklist',1],['existing-checklist',2],['existing-checklist',1],['other-checklist',1],
    ]);
  } finally {
    if(previousOption) Object.defineProperty(globalThis,'Option',previousOption);
    else delete globalThis.Option;
  }
});
