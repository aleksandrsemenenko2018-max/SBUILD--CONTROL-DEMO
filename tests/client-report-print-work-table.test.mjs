import assert from 'node:assert/strict';
import test from 'node:test';
import {renderClientReport} from '../modules/client-report.js';

test('client print groups approved quantities into work columns and keeps photos with their row', () => {
  const node = tag => ({tag,children:[],textContent:'',append(...items){this.children.push(...items);}});
  const doc = {createElement:node,createDocumentFragment:()=>node('fragment')};
  const units=['шт.','м³','м.п.','м²','кг'];
  const report={project:'Synthetic project',period:{start:'2026-12-07',end:'2026-12-13'},
    groups:[['Synthetic zone',units.map((unit,i)=>({id:String(i),date:'2026-12-07',description:'Synthetic work '+i,
      quantity:String(i+1),unit,subtotal:i===4?null:1000}))]],knownTotal:4000,unpricedCount:1};
  const selected=new Map([['2',[{src:'blob:chosen',caption:'ordinary caption',stage:'after'}]]]);
  const locale='en';
  assert.throws(()=>renderClientReport(doc,report,selected,[],locale,{workTable:true}),/Чернетка/);
  report.groups[0][1][4].subtotal=0;
  report.unpricedCount=0;
  const result=renderClientReport(doc,report,selected,[],locale,{workTable:true});
  const section=result.children.find(x=>x.children.some(y=>y.tag==='table'));
  assert.ok(section);
  const table=section.children.find(x=>x.tag==='table');
  assert.deepEqual(table.children[0].children[0].children.map(x=>x.textContent),
    ['Work and date','pcs / m³','Linear m','m²','Other unit','Amount']);
  const rows=table.children[1].children;
  assert.deepEqual(rows.map(row=>row.children.slice(1,5).map(x=>x.textContent)),[
    ['1 шт.','','',''],['2 м³','','',''],['','3 м.п.','',''],['','','4 м²',''],['','','','5 кг']]);
  assert.deepEqual(rows.map(row=>row.children[0].children.filter(x=>x.tag==='figure')
    .map(x=>[x.children[0].src,x.children[0].alt])),[[],[],[['blob:chosen','After work']],[],[]]);
  assert.match(rows[2].children.at(-1).textContent,/10,00/u);
  assert.match(rows[4].children.at(-1).textContent,/0,00/);
  assert.ok(renderClientReport(doc,report).children.some(x=>x.children.some(y=>y.tag==='article')));
});
