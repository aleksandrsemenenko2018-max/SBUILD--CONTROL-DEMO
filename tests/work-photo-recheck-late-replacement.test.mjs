import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountWorkPhotoRechecks } from '../modules/work-photo-rechecks.js';

async function checkLateRetake(mountWorkPhotoRechecks, assert) {
  class Node {
    constructor(tag='div') { this.tag=tag; this.children=[]; this.attrs={}; this.events={}; this.value=''; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children=items; }
    setAttribute(name,value) { this.attrs[name]=value; }
    addEventListener(name,fn) { this.events[name]=fn; }
    querySelector(key) { return this.refs?.[key] ?? null; }
    descendants() { return this.children.filter(item=>item instanceof Node).flatMap(item=>[item,...item.descendants()]); }
  }
  const manager=new Node(), queue=new Node(), rows=new Node(), title=new Node('summary'), refresh=new Node('button');
  queue.refs={summary:title,'[data-recheck-rows]':rows,'[data-recheck-refresh]':refresh};
  const saved=globalThis.document;
  globalThis.document={createElement:tag=>new Node(tag),getElementById:id=>id.endsWith('Manager')?manager:queue};
  try {
    const item={report_id:'r',project_id:'p',status:'changes_requested',review_note:'Потрібно повторити'};
    const first={name:'first.jpg',type:'image/jpeg',size:10}, second={name:'replacement.png',type:'image/png',size:11};
    let finish;
    const deferred=new Promise(resolve=>{finish=resolve});
    const uploaded=[], recorded=[];
    const db={from(){return {select(){return this},eq(){return this},order(){return this},
      async limit(){return {data:recorded.length?[]:[item]}}}},storage:{from(){return {async upload(path,file){
        uploaded.push({path,file});return file===first?deferred:{error:null};
      },async exists(){throw Error('No existence probe expected');}}}},async rpc(name,body){recorded.push({name,body});return {error:null}}};
    const view=mountWorkPhotoRechecks(db,()=>({id:'actor',role:'worker'}),()=>null,()=>{},()=>{});
    await view.loadQueue();
    const [form,input,note]=['form','input','textarea'].map(tag=>rows.descendants().find(n=>n.tag===tag));
    const submit=()=>form.onsubmit({preventDefault(){}});
    input.files=[first];note.value='Старий варіант';
    const pending=submit();
    input.files=[second];note.value='Актуальний варіант';
    finish({error:null});await pending;
    assert.equal(recorded.length,0);
    assert.equal(rows.descendants().find(n=>n.tag==='input'),input);
    assert.equal(input.files[0],second);
    assert.equal(note.value,'Актуальний варіант');
    await submit();
    assert.equal(uploaded.length,2);
    assert.equal(recorded.length,1);
    assert.equal(recorded[0].name,'sbuild_submit_work_photo_recheck');
    assert.equal(recorded[0].body.p_storage_path,uploaded[1].path);
    assert.equal(recorded[0].body.p_note,'Актуальний варіант');

    // With no replacement, the same ordinary upload must still register A once.
    uploaded.length=0;recorded.length=0;
    await view.loadQueue();
    const freshForm=rows.descendants().find(n=>n.tag==='form');
    freshForm.descendants().find(n=>n.tag==='input').files=[first];
    freshForm.descendants().find(n=>n.tag==='textarea').value='Підтверджений варіант А';
    await freshForm.onsubmit({preventDefault(){}});
    assert.equal(uploaded.length,1);
    assert.equal(recorded.length,1);
    assert.equal(recorded[0].body.p_storage_path,uploaded[0].path);
    assert.equal(recorded[0].body.p_note,'Підтверджений варіант А');
  } finally {
    if (saved===undefined) delete globalThis.document; else globalThis.document=saved;
  }
}

test('late upload cannot register a replaced retake draft',async()=>{
  await checkLateRetake(mountWorkPhotoRechecks,assert);
});

async function checkRegistrationLock(mountWorkPhotoRechecks, assert) {
  class Node {
    constructor(tag='div') { this.tag=tag; this.children=[]; this.value=''; this.disabled=false; this.attrs={}; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children=items; }
    setAttribute(name,value) { this.attrs[name]=value; }
    addEventListener() {}
    querySelector(key) { return this.refs?.[key] ?? null; }
    descendants() { return this.children.filter(node=>node instanceof Node).flatMap(node=>[node,...node.descendants()]); }
  }
  const manager=new Node(), queue=new Node(), rows=new Node(), title=new Node(), refresh=new Node('button');
  queue.refs={summary:title,'[data-recheck-rows]':rows,'[data-recheck-refresh]':refresh};
  const saved=globalThis.document;
  globalThis.document={createElement:tag=>new Node(tag),getElementById:id=>id.endsWith('Manager')?manager:queue};
  try {
    const item={report_id:'r',project_id:'p',status:'changes_requested'};
    let started, complete, done=false;
    const entered=new Promise(resolve=>{started=resolve;});
    const response=new Promise(resolve=>{complete=resolve;});
    const calls=[], writes=[];
    const sb={from(){return {select(){return this;},eq(){return this;},order(){return this;},
      async limit(){return {data:done?[]:[item]};}};},storage:{from(){return {async upload(path){writes.push(path);return {error:null};}};}},
      async rpc(_name,params){
        calls.push(params);
        if(calls.length===1){started(); return response;}
        if(calls.length===2) throw new Error('synthetic lost registration response');
        done=true;return {error:null};
      }};
    const view=mountWorkPhotoRechecks(sb,()=>({id:'actor',role:'worker'}),()=>null,()=>{},()=>{});
    await view.loadQueue();
    const [form,file,note]=['form','input','textarea'].map(tag=>rows.descendants().find(node=>node.tag===tag));
    const a={name:'a.jpg',type:'image/jpeg',size:2};
    file.files=[a];note.value='Варіант A';
    const submit=()=>form.onsubmit({preventDefault(){}});
    const first=submit();
    await entered;
    try {
      assert.equal(file.disabled,true);
      assert.equal(note.disabled,true);
      assert.equal(form.attrs['aria-busy'],'true');
    } finally {
      complete({error:{message:'synthetic registration refusal'}});
      await first;
    }
    assert.equal(file.disabled,false);
    assert.equal(note.disabled,false);
    assert.equal(form.attrs['aria-busy'],'false');
    assert.equal(file.files[0],a);
    assert.equal(note.value,'Варіант A');
    assert.equal(rows.descendants().find(node=>node.tag==='form'),form);
    await submit();
    assert.equal(file.disabled,false);
    assert.equal(note.disabled,false);
    assert.equal(form.attrs['aria-busy'],'false');
    assert.equal(rows.descendants().find(node=>node.tag==='form'),form);
    await submit();
    assert.equal(writes.length,1);
    assert.equal(calls.length,3);
    assert.deepEqual(calls[1],calls[0]);
    assert.deepEqual(calls[2],calls[0]);
    assert.equal(rows.descendants().some(node=>node.tag==='form'),false);
  } finally {
    if(saved===undefined) delete globalThis.document; else globalThis.document=saved;
  }
}

test('retake fields are locked only once registration starts and reopen on an active refusal',async()=>{
  await checkRegistrationLock(mountWorkPhotoRechecks,assert);
});
