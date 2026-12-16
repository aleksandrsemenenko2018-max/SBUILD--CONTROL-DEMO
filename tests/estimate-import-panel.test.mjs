import test from 'node:test';
import assert from 'node:assert/strict';
import { mountEstimateImportPanel } from '../modules/estimate-import-panel.js';

test('an owner project loads drafts before the approved-work mapping is enabled', async () => {
  const controls = new Map();
  const node = () => ({ value:'', disabled:false, textContent:'', dataset:{}, listeners:{}, children:[],
    replaceChildren(...options) { this.children=options; this.value=options[0]?.value ?? ''; },
    addEventListener(event, fn) { this.listeners[event]=fn; } });
  const priorOption=globalThis.Option;
  globalThis.Option = class { constructor(text,value) { this.text=text; this.value=value; } };
  const panel={ querySelector(selector) {
    if(!controls.has(selector)) controls.set(selector,node());
    return controls.get(selector);
  } };
  const calls=[];
  try {
    const view=mountEstimateImportPanel({panel,editor:{clear(){},rows(){return[];}}, getState:()=>({
      user:{id:'owner'},profile:{role:'owner',active:true},projects:[{id:'project',name:'Object'}],
    }),db:{async rpc(name,args) {
      calls.push([name,args]);
      return {data:[{project_id:'project',import_id:'saved',title:'Estimate',version:3}]};
    }}});
    view.sync();
    const project=panel.querySelector('[data-estimate-project]');
    project.value='project';
    project.listeners.change();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(calls,[['sbuild_list_estimate_imports',{p_project_id:'project'}]]);
    assert.ok(panel.querySelector('[data-estimate-import]').children.some(option=>option.value==='saved'));
    assert.ok(panel.querySelector('[data-estimate-review-work-link]').disabled);
  } finally { globalThis.Option=priorOption; }
});
