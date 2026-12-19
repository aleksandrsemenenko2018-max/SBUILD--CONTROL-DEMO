import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderClientReport,clientReportRows} from '../modules/client-report.js';

test('print keeps confirmed financial sections before work and planned purchases after receipt evidence',()=>{
 class Node{
  constructor(tag){this.tag=tag;this.children=[];}
  append(...nodes){this.children.push(...nodes.flatMap(node=>node.tag==='fragment'?node.children:[node]));}
 }
 const doc={createDocumentFragment:()=>new Node('fragment'),createElement:tag=>new Node(tag)};
 const report={project:'Синтетичний об’єкт',period:{start:'2026-12-14',end:'2026-12-20'},knownTotal:0,unpricedCount:0,
  groups:[['Секція A / Кімната 1',[{id:'work',date:'2026-12-15',description:'Синтетична робота',quantity:2,unit:'м²',subtotal:0}]]],
  financialBalance:[{label:'Тестові загальні оплати',cents:12345}],
  foreignPayments:[{date:'2026-12-15',original:'2 USD',booked:'85 UAH'}],
  purchasePlan:[{description:'Погоджена тестова закупівля',quantity:'3',unit:'шт',planned_on:null}]};
 const evidence=[{src:'blob:mock-receipt',caption:'Погоджений тестовий чек'}];
 const fragment=renderClientReport(doc,report,new Map(),evidence);
 const sections=fragment.children.filter(node=>node.tag==='section');
 const top=fragment.children.slice(3,5);
 assert.deepEqual(top.map(node=>node.children[0]?.textContent),[
  "Фінансовий баланс за журналом на 2026-12-20","Оригінальна валюта підтверджених оплат"]);
 assert.match(top[0].children[1].textContent,/^Тестові загальні оплати · /);
 assert.match(top[1].children[1].textContent,/вже у балансі/);
 const headings=sections.map(node=>node.children[0]?.textContent);
 assert.equal(headings.at(-1),'Заплановані закупівлі');
 const images=sections.flatMap(node=>node.children).filter(node=>node.tag==='figure');
 assert.equal(images.length,1);
 assert.equal(images[0].children[1].textContent,evidence[0].caption);
 assert.match(sections.at(-1).children[1].textContent,/До суми звіту не входять/);
 const lastRow=clientReportRows(report).at(-1);
 assert.equal(lastRow[5],'Погоджена тестова закупівля');
 assert.equal(lastRow[8],'');
 assert.equal(lastRow[9],'');
});
