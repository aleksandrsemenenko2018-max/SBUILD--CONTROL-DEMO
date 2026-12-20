import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReviewedEstimate } from '../modules/pdf-estimate.js';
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
  const node = tag => ({tag,children:[],append(...children){this.children.push(...children);},
    insertRow(){const row=node('tr'); this.append(row); return row;},
    insertCell(){const cell=node('td'); this.append(cell); return cell;},
    createTHead(){const head=node('thead'); this.append(head); return head;},
    createTBody(){const body=node('tbody'); this.append(body); return body;},
  });
  const print=renderEstimatePresentation({createElement:node,createDocumentFragment:()=>node('fragment')},view);
  assert.deepEqual(print.children.map(part=>part.children[0].textContent), [view.recap.title,...view.details.map(part=>part.title)]);
  assert.ok(print.children.every(part=>part.children[1].children[0].children[0].children.every(th=>th.scope==='col')));
});
