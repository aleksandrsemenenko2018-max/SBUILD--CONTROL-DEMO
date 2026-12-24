import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';
import { mountZoneHierarchy } from '../modules/zone-hierarchy.js';

test('read-only zones relocalize a returned backend failure without repeating the read', async () => {
  const observed = [];
  const make = () => {
    const attrs = new Map();
    const node = {
      value:'', options:[], childElementCount:0, listeners:{},
      setAttribute(name,value){ attrs.set(name,value); },
      getAttribute(name){ return attrs.get(name); },
      removeAttribute(name){ attrs.delete(name); },
      addEventListener(name,cb){ this.listeners[name]=cb; },
      replaceChildren(...items){ this.options=items; this.value=items[0]?.value ?? ''; },
      classList:{add(){}},
    };
    observed.push(node);
    return node;
  };
  const doc={documentElement:{},addEventListener(){},
    querySelectorAll(selector){
      const attribute=/^\[([^\]]+)\]$/.exec(selector)?.[1];
      return attribute ? observed.filter(node=>node.getAttribute(attribute)!==undefined) : [];
    }};
  const language=mountAppLanguage({document:doc,storage:null});
  const fields=Object.fromEntries(['zone_id','kind','parent_id','name','segment'].map(field=>[field,make()]));
  const nodes=Object.fromEntries(['Project','Form','List','Status','Cancel','Reload'].map(part=>['#zoneHierarchy'+part,make()]));
  const form=nodes['#zoneHierarchyForm'];
  form.elements=fields;
  form.querySelector=()=>make();
  const panel={ownerDocument:doc,querySelector:selector=>nodes[selector],addEventListener(){}};
  const project=nodes['#zoneHierarchyProject'], status=nodes['#zoneHierarchyStatus'];
  status.setAttribute('role','status');
  project.value='synthetic-project';
  const calls=[];
  const query={
    select(value){ calls.push(['select',value]); return this; },
    eq(key,value){ calls.push(['eq',key,value]); return this; },
    async order(field){ calls.push(['order',field]); return {data:null,error:{message:'SYNTHETIC_PROVIDER_TEXT'}}; },
  };
  const savedOption=globalThis.Option;
  globalThis.Option=class { constructor(name,value){this.textContent=name;this.value=value;} };
  try {
    mountZoneHierarchy({panel,sb:{from(table){calls.push(['from',table]);return query;}},getState:()=>({
      user:{id:'synthetic-worker'},profile:{active:true,role:'worker'},projects:[{id:'synthetic-project',name:'Fixture'}],
    })});
    await nodes['#zoneHierarchyReload'].listeners.click();
    for (const [locale,message] of [
      ['uk','Не вдалося завантажити структуру об’єкта.'],
      ['en','Could not load the project structure.'],
      ['ru','Не удалось загрузить структуру объекта.'],
    ]) {
      language.setLanguage(locale);
      assert.equal(status.textContent,message);
      assert.doesNotMatch(status.textContent,/SYNTHETIC_PROVIDER_TEXT/);
      assert.equal(project.value,'synthetic-project');
    }
    assert.deepEqual(calls,[['from','sbuild_zones'],['select','id,name,parent_id,kind'],
      ['eq','project_id','synthetic-project'],['order','name']]);
    assert.equal(nodes['#zoneHierarchyList'].options.length,0);
  } finally { globalThis.Option=savedOption; }
});
