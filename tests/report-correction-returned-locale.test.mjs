import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountReportDescriptionCorrections,mountReportQuantityCorrections} from '../modules/work-report-description-corrections.js';

test('returned correction badge follows language without reloading or translating its reason', async () => {
 for (const mount of [mountReportDescriptionCorrections,mountReportQuantityCorrections]) {
  const elements=[];
  const doc={documentElement:{},addEventListener(){},
   querySelectorAll(selector){return selector==='[data-i18n]'?elements.filter(e=>e.getAttribute('data-i18n')):[];},
   createElement(tag){
    const attrs=new Map(), node={tag,ownerDocument:doc,children:[],textContent:'',
     append(...children){this.children.push(...children);},replaceChildren(){this.children=[];},
     setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k);}};
    elements.push(node);return node;
   }};
  const language=mountAppLanguage({document:doc});
  const row=doc.createElement('article');
  let reads=0;
  const decision='Synthetic mixed-language review 42';
  const correction={id:'c',status:'returned',original_description:'original',replacement_description:'new',
   original_quantity:3,replacement_quantity:4,source_unit:'m²',reason:'plain reason',review_reason:decision};
  const query={select(){return this;},eq(){return this;},order(){return this;},async limit(){reads++;return {data:[correction]};}};
  mount({from:()=>query},row,{id:'r',project_id:'p'},{current:()=>true});
  const panel=row.children[0];panel.open=true;await panel.ontoggle();
  const badge=elements.find(e=>e.tag==='strong');
  const note=elements.find(e=>e.textContent==='Рішення: '+decision);
  assert.ok(note);
  for (const [locale, expected] of [['uk','Повернуто'],['ru','Возвращено'],['en','Returned'],['uk','Повернуто']]) {
   language.setLanguage(locale);
   assert.equal(badge.textContent,expected);
   assert.equal(note.textContent,'Рішення: '+decision);
  }
  assert.equal(reads,1);
 }
});
