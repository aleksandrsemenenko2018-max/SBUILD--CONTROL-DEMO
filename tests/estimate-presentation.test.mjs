import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildReviewedEstimate, estimateRows } from '../modules/pdf-estimate.js';
import { translateAppText } from '../modules/app-language.js';
import { buildEstimatePresentation, renderEstimatePresentation } from '../modules/estimate-presentation.js';

test('customer PDF estimate begins with known totals then separates approved work and material by confirmed room', () => {
  const approved = flags => ({approved:true, quantity:2, unit:'м²', workerRate:'9999', ...flags});
  const source = [
    approved({kind:'work', label:'Підготовка А', customerRate:'4.10', roomLabel:'Зона А',roomSource:'synthetic-room-heading'}),
    approved({kind:'work', label:'Підготовка Б', customerRate:'',roomLabel:'Зона А',roomSource:'synthetic-room-heading'}),
    approved({kind:'material',label:'Суміш А',customerRate:'3',roomLabel:'Не підтверджено'}),
    approved({kind:'material',label:'Суміш Б',customerRate:'',roomLabel:'Зона Б',roomSource:'synthetic-room-heading'}),
    approved({kind:'work',label:'У чернетці',customerRate:'40',approved:false}),
  ];
  const reviewed=buildReviewedEstimate(source,'customer');
  const view=buildEstimatePresentation(reviewed,'uk');
  assert.deepEqual(view.recap.rows,[['Роботи',8.2,1],['Матеріали',6,1],['Усього оцінених позицій',14.2,2]]);
  assert.deepEqual(view.details.map(x=>[x.title,x.note]),[
    ['Роботи · Зона А',['Сума оцінених позицій',8.2,'Без розцінки',1]],
    ['Матеріали · Без підтвердженого приміщення',['Підсумок розділу',6]],
    ['Матеріали · Зона Б',['Сума оцінених позицій','','Без розцінки',1]],
  ]);
  assert.deepEqual(view.details.flatMap(x=>x.rows.map(row=>[row[0],row[4],row[5]])),[
    [1,4.1,8.2],[2,'',''],[3,3,6],[4,'',''],
  ]);
  assert.doesNotMatch(JSON.stringify(view), /9999|У чернетці|Не підтверджено/);
  const node = tag => ({tag,children:[],setAttribute(){},append(...children){this.children.push(...children);},
    insertRow(){const row=node('tr'); this.append(row); return row;},
    insertCell(){const cell=node('td'); this.append(cell); return cell;},
    createTHead(){const head=node('thead'); this.append(head); return head;},
    createTBody(){const body=node('tbody'); this.append(body); return body;},
  });
  const print=renderEstimatePresentation({createElement:node,createDocumentFragment:()=>node('fragment')},view);
  assert.deepEqual(print.children.map(part=>part.children[0].textContent), [view.recap.title,...view.details.map(part=>part.title)]);
  assert.ok(print.children.every(part=>part.children[1].children[0].children[0].children.every(th=>th.scope==='col')));
});

test('unsafe customer estimate total is reported before opening a printable popup', () => {
  const ui = readFileSync(new URL('../modules/pdf-estimate-ui.js', import.meta.url), 'utf8');
  const start = ui.indexOf("for (const [id, audience] of [['printPdfWorkerEstimate', 'worker'], ['printPdfCustomerEstimate', 'customer']])");
  const end = ui.indexOf('\nexport function mountPlanClassification', start);
  assert.ok(start >= 0 && end > start);
  const callbacks = new Map(), errors = [];
  let opened = 0;
  const deps = {
    document:{getElementById:id=>({addEventListener:(_,callback)=>callbacks.set(id,callback)})},
    window:{open(){opened++;return null;}},
    buildReviewedEstimate, buildEstimatePresentation, getAppLanguage:()=>null, output:{ownerDocument:{}},
    rows:[{approved:true, kind:'work', label:'Synthetic high total', unit:'м²', quantity:1, customerRate:1e14}],
    status:{}, statusUi:()=>({plain:(_,message)=>errors.push(message)}),
  };
  new Function(...Object.keys(deps),ui.slice(start,end))(...Object.values(deps));
  callbacks.get('printPdfCustomerEstimate')();
  assert.equal(opened,0);
  assert.deepEqual(errors,['Estimate subtotal is outside the supported range.']);
});

test('customer estimate evidence has one real header and each section ends with its own nonrepeating subtotal', () => {
  const ui = readFileSync(new URL('../modules/pdf-estimate-ui.js', import.meta.url), 'utf8');
  const start = ui.indexOf("for (const [id, audience] of [['printPdfWorkerEstimate', 'worker'], ['printPdfCustomerEstimate', 'customer']])");
  const end = ui.indexOf('\nexport function mountPlanClassification', start);
  assert.ok(start >= 0 && end > start);
  const node=tag=>({tag,children:[],attrs:new Map(),append(...children){this.children.push(...children);},
    setAttribute(k,v){this.attrs.set(k,v);},insertRow(){const child=node('tr');this.append(child);return child;},
    insertCell(){const child=node('td');this.append(child);return child;},
    createTHead(){const child=node('thead');this.append(child);return child;},
    createTBody(){const child=node('tbody');this.append(child);return child;}});
  const doc={documentElement:{},head:node('head'),body:node('body'),createElement:node,createDocumentFragment:()=>node('fragment')};
  const callbacks=new Map(),errors=[];
  const rows=[{approved:true,kind:'work',label:'Synthetic first',unit:'m²',quantity:1,customerRate:4,page:2},
    {approved:true,kind:'work',label:'Synthetic last',unit:'m²',quantity:3,customerRate:'',page:3}];
  const deps={document:{getElementById:id=>({addEventListener:(_,cb)=>callbacks.set(id,cb)})},
    window:{open:()=>({document:doc})},buildReviewedEstimate,buildEstimatePresentation,renderEstimatePresentation,estimateRows,translateAppText,
    getAppLanguage:()=>({language:'en'}),output:{ownerDocument:{}},rows,status:{},statusUi:()=>({plain:(_,msg)=>errors.push(msg)})};
  new Function(...Object.keys(deps),ui.slice(start,end))(...Object.values(deps));
  callbacks.get('printPdfCustomerEstimate')();
  assert.deepEqual(errors,[]);
  const evidence=doc.body.children.find(x=>x.attrs.has('data-estimate-print-evidence'));
  assert.deepEqual(evidence.children.map(x=>x.tag),['thead','tbody']);
  assert.ok(evidence.children[0].children[0].children.every(x=>x.scope==='col'));
  assert.equal(evidence.children[1].children.length,2);
  assert.deepEqual(evidence.children[1].children.map(row=>row.children[5].textContent),[2,3]);
  const detail=doc.body.children.find(x=>x.tag==='fragment').children[1].children[1];
  assert.deepEqual(detail.children.map(x=>x.tag),['thead','tbody','tbody']);
  const tail=detail.children.at(-1);
  assert.ok(tail.attrs.has('data-estimate-print-section-tail'));
  assert.equal(tail.children.length,2);
  assert.equal(tail.children[0].children[1].textContent,'Synthetic last');
  assert.equal(tail.children[1].children[0].colSpan,6);
  assert.equal(tail.children[1].children[0].textContent,'Total of priced items · 4 · Unpriced items · 1');
});
