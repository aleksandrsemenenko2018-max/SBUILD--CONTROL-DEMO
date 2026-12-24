import test from 'node:test';
import assert from 'node:assert/strict';
import { mountDictatedWorkPreview } from '../modules/dictated-work-ui.js';
test('existing preview cannot be reconfirmed or applied during another local probe/capture and survives cancellation',async()=>{
 const attributes=new Map();
 function node(){const attrs=new Map(),children=[];return {childElementCount:0,value:'',textContent:'',children,checked:false,
   setAttribute(k,v){attrs.set(k,v)},getAttribute(k){return attrs.get(k)},removeAttribute(k){attrs.delete(k)},
   replaceChildren(...items){children.splice(0,children.length,...items);this.value=items[0]?.value??''},
   append(...items){children.push(...items)}};
 }
 const doc={documentElement:{},querySelectorAll:()=>[],addEventListener(){},createElement:node};
 globalThis.document=doc;globalThis.Option=function(t,v){const n=node();n.textContent=t;n.value=v;return n};
 let release, instance, starts=0,applied=[];
 class FakeRecognition {
   processLocally=false;
   static available(){return new Promise(resolve=>{release=resolve})}
   start(){starts++;instance=this}
   stop(){this.onend?.()}
   abort(){this.onend?.()}
 }
 const original=Object.getOwnPropertyDescriptor(globalThis,'SpeechRecognition');
 Object.defineProperty(globalThis,'SpeechRecognition',{value:FakeRecognition,configurable:true});
 try {
  const panel={ownerDocument:doc,querySelector(k){if(!attributes.has(k))attributes.set(k,node());return attributes.get(k)},addEventListener(){}};
  const get=k=>panel.querySelector('[data-'+k+']');
  const scope={actor:'worker',projectId:'p',zones:[{id:'z',project_id:'p',name:'Кімната 1'}],catalog:[]};
  const {sync}=mountDictatedWorkPreview({panel,getScope:()=>scope,onApply:payload=>{applied.push(payload);return true}});
  sync();const typed='Кімната 1 | Фарбування | 8 м²';get('transcript').value=typed;
  get('parse').onclick();assert.equal(get('dictated-lines').children.length,1);
  let capture=get('start-local').onclick();
  // Even a stale event from a previously focused confirm checkbox cannot apply the old preview.
  get('confirm').checked=true;get('confirm').onchange();await get('apply').onclick();assert.equal(applied.length,0);
  assert.equal(get('confirm').disabled,true);assert.equal(get('apply').disabled,true);
  get('stop-local').onclick();release('available');await capture;
  assert.equal(starts,0);assert.equal(get('transcript').value,typed);assert.equal(get('dictated-lines').children.length,1);
  assert.equal(get('confirm').disabled,false);assert.equal(get('confirm').checked,false);
  capture=get('start-local').onclick();release('available');await capture;
  assert.equal(starts,1);assert.equal(get('confirm').disabled,true);
  get('confirm').checked=true;get('confirm').onchange();await get('apply').onclick();assert.equal(applied.length,0);
  instance.stop();
  assert.equal(get('confirm').disabled,false);assert.equal(get('confirm').checked,false);
  get('confirm').checked=true;get('confirm').onchange();await get('apply').onclick();
  assert.equal(applied.length,1);assert.equal(applied[0].rows[0].quantity,8);assert.equal(applied[0].zoneId,'z');
 } finally {
  if(original)Object.defineProperty(globalThis,'SpeechRecognition',original);else delete globalThis.SpeechRecognition;
 }
});
