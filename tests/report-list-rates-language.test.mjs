import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {mountAppLanguage} from '../modules/app-language.js';
import {reportRateAmount} from '../modules/estimate-finance.js';

test('report rate captions repaint without new reads or exposing an owner-only amount',()=>{
  const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
  const start=app.indexOf('const t=document.createElement("span");t.textContent=r.work_date+',app.indexOf('async function loadReports('));
  const end=app.indexOf('d.append(t);',start)+'d.append(t);'.length;
  assert.ok(start>=0&&end>start);
  const nodes=[];
  class Node {
    constructor(){this.raw='';this.children=[];this.attrs=new Map();}
    get childElementCount(){return this.children.length;}
    set textContent(s){this.raw=String(s);this.children=[];}
    get textContent(){return this.raw+this.children.map(n=>n.textContent).join('');}
    append(...children){this.children.push(...children);}
    setAttribute(k,v){this.attrs.set(k,v);}
    getAttribute(k){return this.attrs.get(k)??null;}
    removeAttribute(k){this.attrs.delete(k);}
  }
  const doc={documentElement:{},addEventListener(){},createElement(){const n=new Node();nodes.push(n);return n;},
    querySelectorAll(s){return nodes.filter(n=>s.startsWith('[data-')&&n.getAttribute(s.slice(1,-1))!==null);}};
  const i18n=mountAppLanguage({document:doc,storage:null});
  const report={id:'report-q',work_date:'2026-11-23',description:'QA Стіна',quantity:0.5,unit:'м²',worker_rate:2.01,status:'owner_approved'};
  const rates=new Map([[report.id,4.03]]);let clientReads=0;
  const clientRates={get(id){clientReads++;return rates.get(id);}};
  const render=owner=>{const d=doc.createElement('div');
    new Function('document','r','d','i18n','ownerAccess','clientRates','reportRateAmount',app.slice(start,end))
      (doc,report,d,i18n,()=>owner,clientRates,reportRateAmount);return d;};
  const owner=render(true);const reads=clientReads;
  i18n.setLanguage('en');
  assert.match(owner.textContent,/QA Стіна · 0\.5 м² · Worker 1\.01 грн · Customer 2\.02 грн/);
  i18n.setLanguage('ru');assert.match(owner.textContent,/Работнику 1\.01 грн · Заказчику 2\.02 грн/);
  assert.equal(clientReads,reads);
  const worker=render(false);assert.equal(clientReads,reads);
  i18n.setLanguage('en');assert.match(worker.textContent,/Worker 1\.01 грн/);
  assert.doesNotMatch(worker.textContent,/Customer|2\.02 грн/);
  assert.equal(report.id,'report-q');
});
