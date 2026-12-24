import assert from 'node:assert/strict';import test from 'node:test';import {readFile} from 'node:fs/promises';import {mountAppLanguage} from '../modules/app-language.js';
test('customer snapshot access distinguishes empty and unavailable and clears localized feedback',async()=>{
 const app=await readFile(new URL('../app.html',import.meta.url),'utf8'),attrs={};
 const status={textContent:'',childElementCount:0,setAttribute(k,v){attrs[k]=v},getAttribute(k){return attrs[k]},removeAttribute(k){delete attrs[k]}};
 const list={replaceChildren(){}},share={open:false,querySelector:s=>s==='ul'?list:status,addEventListener(k,f){this[k]=f}},nodes={customerSnapshotShare:share,photoProject:{value:'p'},clientWeek:{value:'2026-12-14'}};
 const doc={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'&&attrs['data-i18n']?[status]:[]},addEventListener(){},removeEventListener(){}};
 const i18n=mountAppLanguage({document:doc,storage:null});i18n.setLanguage('en');
 let reads=0;const sb={rpc(n,p,o){assert.equal(n,'sbuild_customer_snapshot_candidates');assert.deepEqual(p,{p_project_id:'p',p_week_start:'2026-12-14'});assert.deepEqual(o,{get:true});reads++;return Promise.resolve(reads===1?{data:[]}:{error:true})}};
 const start=app.indexOf('const customerShare=e("customerSnapshotShare");'),end=app.indexOf('\nconst clientCsv=',start);assert.ok(start>=0&&end>start);
 const reset=Function('e','user','clientIsOwner','sb','i18n',app.slice(start,end)+'\nreturn resetCustomerSharing;')(x=>nodes[x],{id:'synthetic-owner'},()=>true,sb,i18n);
 share.open=true;await share.toggle();assert.equal(status.textContent,'There are no active customers on this project.');i18n.setLanguage('ru');assert.equal(status.textContent,'На объекте нет активных заказчиков.');
 reset();i18n.setLanguage('en');assert.equal(status.textContent,'');share.open=true;await share.toggle();assert.equal(status.textContent,'No snapshot is available for this week, or access could not be loaded.');assert.equal(reads,2);
});
