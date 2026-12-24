import test from 'node:test';
import assert from 'node:assert/strict';
import { mountEstimateImportPanel } from '../modules/estimate-import-panel.js';

function withElementAttributes(node) {
  const attributes = new Map();
  return Object.assign(node, {
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    removeAttribute(name) { attributes.delete(name); },
  });
}

test('an owner project loads drafts before the approved-work mapping is enabled', async () => {
  const controls = new Map();
  const node = () => ({ value:'', disabled:false, textContent:'', dataset:{}, listeners:{}, children:[],
    replaceChildren(...options) { this.children=options; this.value=options[0]?.value ?? ''; },
    addEventListener(event, fn) { this.listeners[event]=fn; } });
  const priorOption=globalThis.Option;
  globalThis.Option = class { constructor(text,value) { this.text=text; this.value=value; } };
  const panel={ ownerDocument:{activeElement:null}, querySelector(selector) {
    if(!controls.has(selector)) controls.set(selector,withElementAttributes(node()));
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

test('switching estimate projects must not discard unsaved rows without confirmation', async () => {
  const controls = new Map();
  const node = () => ({value:'', disabled:false, textContent:'', dataset:{}, listeners:{},
    replaceChildren(...options) { this.value=options[0]?.value ?? ''; },
    addEventListener(event, fn) { this.listeners[event]=fn; } });
  const priorOption=globalThis.Option, priorWindow=globalThis.window;
  globalThis.Option=class { constructor(text,value) { this.text=text; this.value=value; } };
  let allow=false, shown=0;
  globalThis.window={confirm(){shown++;return allow;}};
  const panel={ownerDocument:{activeElement:null},querySelector(selector) {
    if(!controls.has(selector)) controls.set(selector,withElementAttributes(node()));
    return controls.get(selector);
  }};
  const projects=[{id:'qa-a',name:'А'},{id:'qa-b',name:'Б'}], calls=[];
  let rows=[];
  try {
    const view=mountEstimateImportPanel({panel,editor:{clear(){rows=[];},rows(){return rows;}},
      getState:()=>({user:{id:'qa-owner'},profile:{role:'owner',active:true},projects}),
      db:{async rpc(name,args) {calls.push([name,args.p_project_id]);return {data:[]};}}});
    view.sync();
    const project=panel.querySelector('[data-estimate-project]');
    const title=panel.querySelector('[data-estimate-title]');
    project.value='qa-a'; project.listeners.change();
    await new Promise(resolve=>setImmediate(resolve));
    rows=[{name:'Не перевірений рядок QA'}]; title.value='Незбережена назва QA';
    project.value='qa-b'; project.listeners.change();
    assert.equal(shown,1);
    assert.equal(project.value,'qa-a');
    assert.equal(title.value,'Незбережена назва QA');
    assert.equal(rows.length,1);
    assert.deepEqual(calls,[['sbuild_list_estimate_imports','qa-a']]);
    allow=true;
    project.value='qa-b'; project.listeners.change();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(shown,2);
    assert.equal(project.value,'qa-b');
    assert.equal(rows.length,0);
    assert.equal(title.value,'');
    assert.deepEqual(calls,[['sbuild_list_estimate_imports','qa-a'],['sbuild_list_estimate_imports','qa-b']]);
  } finally { globalThis.Option=priorOption; globalThis.window=priorWindow; }
});

test('draft actions cannot discard an estimate title entered before its first row without confirmation', async () => {
  const controls = new Map();
  const node = () => ({ value:'', disabled:false, textContent:'', dataset:{}, listeners:{},
    replaceChildren(...options) { this.value=options[0]?.value ?? ''; },
    addEventListener(event, fn) { this.listeners[event]=fn; } });
  const priorOption = globalThis.Option, priorWindow = globalThis.window;
  globalThis.Option = class { constructor(text,value) { this.text=text; this.value=value; } };
  const prompts = [];
  globalThis.window = { confirm(message) { prompts.push(message); return false; } };
  const panel = { ownerDocument:{activeElement:null}, querySelector(selector) {
    if (!controls.has(selector)) controls.set(selector,withElementAttributes(node()));
    return controls.get(selector);
  }};
  const control = name => panel.querySelector('[data-estimate-' + name + ']');
  let replaced = false;
  try {
    const view = mountEstimateImportPanel({ panel,
      getState: () => ({ user:{id:'owner'}, profile:{role:'owner',active:true}, projects:[{id:'project',name:'Об’єкт'}] }),
      editor: { rows() { return []; }, clear() {}, replace() { replaced = true; } },
      db: { async rpc(name) {
        const draft = { project_id:'project', import_id:'saved', title:'Стара версія', version:1, rows:[] };
        return { data:name==='sbuild_get_estimate_import' ? draft : [draft] };
      }},
    });
    view.sync();
    control('project').value = 'project';
    control('project').listeners.change();
    await new Promise(resolve => setImmediate(resolve));
    control('title').value = 'Новий кошторис, ще без рядків';
    control('new').listeners.click();
    assert.equal(control('title').value, 'Новий кошторис, ще без рядків');
    control('import').value = 'saved';
    control('open').listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(control('title').value, 'Новий кошторис, ще без рядків');
    assert.equal(replaced, false);
    assert.equal(prompts.length, 2);
  } finally {
    globalThis.Option = priorOption;
    globalThis.window = priorWindow;
  }
});
