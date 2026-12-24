import test from 'node:test';
import assert from 'node:assert/strict';
import { mountAppLanguage } from '../modules/app-language.js';
import { mountCustomerHiddenPhotoShare } from '../modules/customer-hidden-archive.js';
test('customer selector and pending access status follow locale without changing selected customer or fetching again', async () => {
  const nodes=new Set();
  function node() {
    const attrs=new Map();
    const n={childElementCount:0,textContent:'',value:'',hidden:false,
      setAttribute(k,v){attrs.set(k,v)},getAttribute(k){return attrs.get(k)},
      removeAttribute(k){attrs.delete(k)}};
    nodes.add(n); return n;
  }
  globalThis.Option=class {constructor(t,v){Object.assign(this,node());this.textContent=t;this.value=v;nodes.add(this)}};
  const doc={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?[...nodes].filter(n=>n.getAttribute('data-i18n')):[]},addEventListener(){}};
  const language=mountAppLanguage({document:doc,storage:null});
  const picker=Object.assign(node(),{items:[],disabled:false,get length(){return this.items.length},
    replaceChildren(...items){this.items=items;this.value=items[0]?.value??''}});
  const status=node(), preview=node(), prepare=node(), form={elements:{customer:picker,confirm:{checked:false}},reset(){}};
  let toggle;
  const panel={ownerDocument:doc,open:true,querySelector(s){return {'form':form,'img':preview,'[role=status]':status,'[data-preview-copy]':prepare}[s]},addEventListener(k,fn){if(k==='toggle')toggle=fn}};
  const rows=[{name:'Ім’я {name}',share_state:'shared',customer_id:'a'},{name:'Raw name',share_state:'revoked',customer_id:'b'}];
  let calls=0;
  mountCustomerHiddenPhotoShare({db:{rpc:async()=>{calls++;return {data:rows}}},panel,getScope:()=>({actor:'owner',photoId:'p'}),download:async()=>{throw Error('unused')}});
  await toggle();
  picker.value='b';
  await form.onsubmit({preventDefault(){},submitter:{value:'grant',disabled:false}});
  assert.equal(status.textContent,'Підготуйте й погодьте копію фото.');
  language.setLanguage('en');
  assert.equal(status.textContent,'Prepare and confirm the photo copy.');
  assert.deepEqual(picker.items.map(x=>x.textContent),['Ім’я {name} · access granted','Raw name · access revoked']);
  language.setLanguage('ru');
  assert.equal(status.textContent,'Подготовьте и подтвердите копию фото.');
  assert.equal(picker.items[1].textContent,'Raw name · доступ отозван');
  assert.equal(picker.value,'b');
  assert.equal(calls,1);
});
