import assert from 'node:assert/strict';
import test from 'node:test';
import {mountLocalConstructionHelper} from '../modules/local-construction-helper.js';
import {mountAppLanguage} from '../modules/app-language.js';
test('unverified official catalogue notice and link relocalize without sending the query or changing verified source results',()=>{
 const nodes=[];let doc;
 class Node {
  constructor(){this.ownerDocument=doc;this.attrs=new Map();this.children=[];this._text='';this.value='';this.handlers={};nodes.push(this)}
  get childElementCount(){return this.children.filter(x=>x instanceof Node).length}
  get textContent(){return this._text+this.children.map(x=>x instanceof Node?x.textContent:x).join('')}
  set textContent(v){this._text=String(v??'');this.children=[]}
  setAttribute(k,v){this.attrs.set(k,v)}getAttribute(k){return this.attrs.get(k)??null}removeAttribute(k){this.attrs.delete(k)}
  replaceChildren(...items){this.children=items;this._text=''}append(...items){this.children.push(...items)}
  addEventListener(k,f){this.handlers[k]=f}
 }
 doc={documentElement:{},createElement:()=>new Node(),querySelectorAll:s=>nodes.filter(n=>n.attrs.has(s.slice(1,-1))),addEventListener(){}};
 const lang=mountAppLanguage({document:doc,storage:null});
 const question=new Node(),answer=new Node(),recent=new Node(),status=new Node(),form={elements:{question}},ownerLog={querySelector:s=>s==='ol'?recent:status};
 const panel={querySelector:s=>({form,'[data-helper-answer]':answer,'[data-helper-owner-log]':ownerLog})[s]};
 const calls=[],db={rpc(...args){calls.push(args);return Promise.resolve({data:[],error:null})}};
 const helper=mountLocalConstructionHelper(db,panel,()=>({actor:'synthetic-worker',project:'synthetic-project',owner:false}));helper.sync();panel.open=true;
 const q='Технічний лист для Ceresit QA Mix 99';question.value=q;
 form.onsubmit({preventDefault(){}});let [notice,,link]=answer.children;
 assert.match(notice.textContent,/не перевірений технічний лист/);assert.equal(link.href,'https://www.ceresit.ua/documents.html');assert.equal(link.textContent,'Офіційний каталог виробника');
 lang.setLanguage('en');assert.match(notice.textContent,/not a verified technical data sheet/);assert.equal(link.textContent,"Manufacturer's official catalogue");assert.equal(question.value,q);
 lang.setLanguage('ru');assert.match(notice.textContent,/не проверенный технический лист/);assert.equal(link.textContent,'Официальный каталог производителя');assert.equal(link.href,'https://www.ceresit.ua/documents.html');
 question.value='Як застосувати CT17?';question.handlers.input();assert.equal(answer.textContent,'');form.onsubmit({preventDefault(){}});assert.match(answer.textContent,/Ceresit CT 17/u);assert.equal(answer.children.at(-1).textContent,'Источник');assert.notEqual(answer.children.at(-1).href,link.href);assert.deepEqual(calls,[]);
});
