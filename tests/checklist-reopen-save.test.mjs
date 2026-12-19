import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function runChecklistReopen(app, assert) {
  const begin=app.indexOf(' let submitOrdered, saveOrdered, updating=false;');
  const start=begin>=0?begin:app.indexOf(' const actionIdentity=JSON.stringify([authEpoch,actor,pid,x.id]);');
  const stop=app.indexOf('\n mountChecklistPause',start);
  assert.ok(start>=0&&stop>start);
  const follow=app.match(/^ const activeActionState=checklistActionStates\.get\(actionIdentity\);\n[^\n]+\n syncOrdered\(\);/m)?.[0]||'';
  const build=new Function('env',`
    const {actor,user,pid,e,sb,i18n,x,message,load,document,wrap,ordered,checkboxes,items,canEdit,version,checklistActionStates}=env;
    let authEpoch=3;
    const getVersion=()=>env.analyticsVersion();
    ${app.slice(start,stop).replace(/version===analyticsVersion/g,'version===getVersion()')}
    ${follow}
  `);
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  let project='project-a',version=1,reloads=0;
  const calls=[],shared=new Map();
  const env={actor:'actor',user:{id:'actor'},e:()=>({value:project}),i18n:{setText(node,label){node.label=label;}},
    message:{textContent:'unrelated feedback'},load:async()=>{reloads++;},checklistActionStates:shared,
    analyticsVersion:()=>version,document:{createElement(tag){return {tag,textContent:'',disabled:false,setAttribute(){}};}},
    sb:{from(){const row={keys:{}};return {update(data){row.payload=data;return this;},eq(k,v){row.keys[k]=v;return this;},
      select(){return this;},async maybeSingle(){calls.push(row);return calls.length===1?hold:{data:{id:row.keys.id,status:row.payload.status}};}};}}};
  const create=(id,checked=false)=>{
    const children=[],wrap={isConnected:true,append(node){children.push(node);}};
    const tick={checked};
    build({...env,pid:project,x:{id},wrap,ordered:false,version,canEdit:true,checkboxes:[tick],items:[{text:'Огляд QA'}]});
    return {wrap,tick,button:children.find(node=>node.tag==='button'),feedback:children.find(node=>node.tag==='p')};
  };
  const first=create('same',true);
  const original=first.button.onclick();
  first.wrap.isConnected=false;
  version++;
  const reopened=create('same',true);
  const unrelated=create('other',true);
  try {
    assert.equal(reopened.button.disabled,true);
    assert.equal(unrelated.button.disabled,false);
    project='project-b';version++;
    assert.equal(create('same',true).button.disabled,false);
    project='project-a';version--;
    await reopened.button.onclick();
    assert.equal(calls.length,1);
  } finally {
    release({error:{message:'Синтетична відмова А'}});
    await original;
  }
  assert.equal(reopened.button.disabled,false);
  assert.equal(reopened.feedback.textContent,'Синтетична відмова А');
  assert.equal(reopened.tick.checked,true);
  assert.equal(unrelated.feedback.textContent,'');
  assert.equal(env.message.textContent,'unrelated feedback');
  assert.equal(reloads,0);
  assert.equal(calls.length,1);
  await reopened.button.onclick();
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1].keys,{id:'same',project_id:'project-a'});
  assert.equal(reloads,1);
}

test('reopening the same checklist preserves its pending lock and exposes a rejected save for explicit retry',async()=>{
  await runChecklistReopen(readFileSync(new URL('../app.html',import.meta.url),'utf8'),assert);
});
