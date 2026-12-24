import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountClientPurchasePlanEditor} from '../modules/client-purchase-plan.js';

const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
function slice(from,to){
  const a=app.indexOf(from),b=app.indexOf(to,a);
  assert.ok(a>=0&&b>a);return app.slice(a,b);
}
function element(tag,text='',key=null){
  const attrs=new Map(key?[['data-i18n',key]]:[]);
  return {tag,textContent:text,children:[],value:'',
    get childElementCount(){return this.children.length;},
    getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),
    removeAttribute:k=>attrs.delete(k),append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;}};
}
function markedLeaves(markup){
  return [...markup.matchAll(/<(\w+)\b[^<>]*\bdata-i18n="([^"]+)"[^<>]*>([^<>]*)<\/\1>/gu)]
    .map(match=>element(match[1],match[3],match[2]));
}

test('report and estimate leaves translate and a purchase-plan row cloned after EN keeps its localized captions',()=>{
  const report=slice('<p><a href="./portfolio.html"','<p data-receipt-status role="status"></p><div data-receipt-rows></div></div>');
  const drawings=slice('<section id="drawings" class="hidden">','id="printPdfCustomerEstimate"');
  const purchaseTemplate=slice('<template data-plan-template>','</template>');
  const staticLeaves=markedLeaves(report.replace(purchaseTemplate,'')+drawings);
  const rows=element('div'),all=n=>[n,...n.children.flatMap(all)];
  const doc={documentElement:{},addEventListener(){},
    querySelectorAll:q=>q.startsWith('[data-')?[...staticLeaves,...all(rows)].filter(n=>n.getAttribute(q.slice(1,-1))!==null):[]};
  const i18n=mountAppLanguage({document:doc,storage:null});
  const find=(nodes,key)=>nodes.find(n=>n.getAttribute('data-i18n')===key)?.textContent;
  const template={content:{firstElementChild:{cloneNode(){
    const row=element('fieldset'),controls=new Map();
    for(const name of ['description','quantity','unit','planned_on'])controls.set('[name='+name+']',element('input'));
    const remove=markedLeaves(purchaseTemplate).find(n=>n.tag==='button')??element('button');
    controls.set('[data-plan-remove]',remove);
    row.append(...markedLeaves(purchaseTemplate).filter(n=>n.tag!=='button'),remove,...[...controls.values()].filter(n=>n!==remove));
    row.querySelector=selector=>controls.get(selector);
    row.querySelectorAll=selector=>selector==='[data-i18n]'?all(row).filter(n=>n.getAttribute('data-i18n')!==null):[];
    return row;
  }}}};
  const add=element('button'),submit=element('button'),status=element('p');
  const form={elements:{approved:{checked:false}},reset(){this.elements.approved.checked=false;},
    querySelector:s=>({'[data-plan-rows]':rows,'template':template,'[data-plan-status]':status,'[data-plan-add]':add,'[type=submit]':submit})[s]};
  const panel={ownerDocument:doc,querySelector:s=>s==='form'?form:null};
  let writes=0;
  const plan=mountClientPurchasePlanEditor(panel,{publish:async()=>{writes++;},onSaved:async()=>{}});
  i18n.setLanguage('en');
  assert.equal(find(staticLeaves,'clientReportControls.build'),'Generate report');
  assert.equal(find(staticLeaves,'clientReportControls.confirmLink'),'I confirm linking the whole payment to the selected issued report');
  assert.equal(find(staticLeaves,'clientReportControls.xlsx'),'Download Excel');
  assert.equal(find(staticLeaves,'clientOperationControls.submit'),'Publish operation');
  assert.equal(find(staticLeaves,'estimateControls.drawings'),'PDF drawings');
  assert.equal(find(staticLeaves,'estimateControls.import'),'Import CSV or XLSX estimate');
  assert.equal(find(staticLeaves,'estimateControls.saveDraft'),'Save draft');
  assert.equal(find(staticLeaves,'estimateControls.customerExcel'),'Customer estimate · Excel');
  plan.open({project:'p',start_day:'2026-01-01',end_day:'2026-01-07'});
  const first=rows.children[0];
  assert.equal(find(all(first),'purchasePlanControls.remove'),'Remove row');
  assert.equal(find(all(first),'zoneHierarchy.name'),'Name');
  first.querySelector('[name=description]').value='Суміш QA';
  first.querySelector('[name=quantity]').value='12,75';
  first.querySelector('[name=unit]').value='кг';
  form.elements.approved.checked=true;
  add.onclick();
  assert.equal(rows.children.length,2);
  assert.equal(find(all(rows.children[1]),'purchasePlanControls.date'),'Planned date');
  i18n.setLanguage('ru');
  assert.equal(find(staticLeaves,'clientReportControls.build'),'Сформировать отчёт');
  assert.equal(find(staticLeaves,'estimateControls.import'),'Импортировать смету CSV или XLSX');
  assert.equal(find(all(first),'purchasePlanControls.remove'),'Удалить строку');
  i18n.setLanguage('uk');
  assert.equal(find(all(rows.children[1]),'purchasePlanControls.date'),'Планова дата');
  assert.equal(first.querySelector('[name=description]').value,'Суміш QA');
  assert.equal(first.querySelector('[name=quantity]').value,'12,75');
  assert.equal(first.querySelector('[name=unit]').value,'кг');
  assert.equal(form.elements.approved.checked,true);
  assert.equal(writes,0);
});
