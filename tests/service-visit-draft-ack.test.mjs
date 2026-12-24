import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

test('a confirmed one-off visit does not erase the next reason typed while waiting', async () => {
  const source=await readFile(new URL('../modules/service-visits.js',import.meta.url),'utf8');
  class Node {
    constructor() {
      this.value='';this.events={};this.nodes=new Map();this.children=[];
      this.classList={add(){},toggle(){}};
    }
    addEventListener(name,fn) { this.events[name]=fn; }
    querySelector(key) { if(!this.nodes.has(key))this.nodes.set(key,new Node());return this.nodes.get(key); }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children=items; if(items.some(x=>x instanceof Option))this.value=items[0]?.value??''; }
  }
  class Option {constructor(text,value){this.textContent=text;this.value=value;}}
  const panel=new Node(), form=panel.querySelector('form');
  panel.ownerDocument={createElement:()=>new Node(),addEventListener(){}};panel.open=true;
  form.elements={specialist:new Node(),title:new Node(),date:new Node()};
  form.reset=()=>{ for(const input of Object.values(form.elements))input.value=''; };
  const calls=[],replies=[];
  const db={from(table){
    const api={select(){return this;},eq(){return this;},order(){return this;},limit(){return this;},
      then(resolve){return Promise.resolve(table==='sbuild_service_projects'?{data:[{project_id:'a'}]}:{data:[]}).then(resolve);}};
    return api;
  },rpc(name,params){
    if(name==='sbuild_work_assignment_roster')return Promise.resolve({data:[{user_id:'worker',full_name:'Synthetic Worker'}]});
    calls.push({name,params});
    const reply=Promise.withResolvers();replies.push(reply);return reply.promise;
  }};
  const create=new Function('Option','document','FormData','mountUrgentServiceRequest','mountServiceNightIntervals',
    'mountServiceVisitRates','getAppLanguage','translateAppText','crypto',
    source.replace(/^import .*$/gm,'').replace('export function','function')+'\nreturn mountServiceVisits;');
  const stub=()=>({setScope(){},suspend(){},reset(){},refresh(){}});
  const mount=create(Option,panel.ownerDocument,class extends Map{constructor(form){
    super(Object.entries(form.elements).map(([k,v])=>[k,v.value]));
  }},stub,stub,stub,()=>null,(_lang,key)=>key,{randomUUID:()=> 'synthetic-'+(calls.length+1)});
  mount({sb:db,panel,getState:()=>({user:{id:'owner'},profile:{role:'owner',active:true},projects:[{id:'a',name:'A'}]})});
  async function ready() {
    for(let i=0;i<30;i++){
      if(form.elements.specialist.children.some(x=>x.value==='worker'))return;
      await Promise.resolve();
    }
    assert.fail('Roster did not load');
  }
  panel.events.toggle();await ready();
  panel.open=false;panel.events.toggle();
  panel.open=true;panel.events.toggle();
  await ready();
  for(let i=0;i<12;i++)await Promise.resolve();
  form.elements.specialist.value='worker';
  form.elements.date.value='2026-12-18';
  form.elements.title.value='First visit';
  form.events.input?.();
  form.onsubmit({preventDefault(){}});
  assert.equal(calls.length,1);
  form.elements.title.value='New unsubmitted reason';
  form.events.input?.();
  replies[0].resolve({data:calls[0].params.p_visit_id});
  for(let i=0;i<20;i++)await Promise.resolve();
  assert.equal(form.elements.title.value,'New unsubmitted reason');
  assert.equal(form.elements.specialist.value,'worker');
  assert.equal(form.elements.date.value,'2026-12-18');
  assert.equal(calls.length,1);
  assert.equal(calls[0].params.p_title,'First visit');
});
