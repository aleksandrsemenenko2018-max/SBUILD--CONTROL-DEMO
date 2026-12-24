import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountWorkReportSupplement} from '../modules/work-report-supplements.js';

test('supplement controls and pending, failed and confirmed feedback follow language without changing or resubmitting input', async t => {
  const elements=[];
  let resets=0,refreshes=0;
  const doc={documentElement:{},addEventListener(){},
    querySelectorAll(selector){return selector==='[data-i18n]'?elements.filter(e=>e.getAttribute('data-i18n')):[];},
    createElement(tag){
      const attrs=new Map();
      const node={tag,ownerDocument:doc,children:[],textContent:'',value:'',
        append(...children){this.children.push(...children);},reset(){resets++;},
        setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k);},removeAttribute(k){attrs.delete(k);}};
      elements.push(node);return node;
    }};
  const oldDoc=globalThis.document,oldOption=globalThis.Option;
  globalThis.document=doc;globalThis.Option=function(text,value){this.textContent=text;this.value=value;};
  t.after(()=>{globalThis.document=oldDoc;globalThis.Option=oldOption;});
  const language=mountAppLanguage({document:doc,storage:null}),row=doc.createElement('article');
  const id='10000000-0000-4000-8000-000000000901';
  const calls=[];let finish;
  const sb={rpc(name,payload){calls.push({name,payload});return new Promise(resolve=>{finish=resolve;});}};
  mountWorkReportSupplement(row,{id,unit:'м²'},{sb,canSubmit:()=>true,units:['м²','м'],async refresh(){refreshes++;throw Error('Read unavailable');}});
  const [summary,form]=row.children[0].children;
  const [descriptionLabel,quantityLabel,unitLabel,submit,feedback]=form.children;
  const [description,quantity,unit]=[descriptionLabel,quantityLabel,unitLabel].map(l=>l.children.at(-1));
  const caption=l=>l.children.find(n=>n.tag==='span')?.textContent??l.textContent;
  description.value='Робота {name} <literal>';quantity.valueAsNumber=2.125;unit.value='м²';
  const event={preventDefault(){}};
  const first=form.onsubmit(event);
  language.setLanguage('ru');
  assert.deepEqual([summary.textContent,caption(descriptionLabel),caption(quantityLabel),caption(unitLabel),submit.textContent,feedback.textContent],
    ['Добавить пропущенную работу','Вид работ','Объём','Единица','Подать отдельный отчёт','Отправляем отчёт…']);
  await form.onsubmit(event);
  assert.equal(calls.length,1);
  assert.deepEqual([description.value,quantity.valueAsNumber,unit.value],['Робота {name} <literal>',2.125,'м²']);
  assert.equal(submit.disabled,true);
  finish({error:{code:'22023'}});await first;
  language.setLanguage('en');
  assert.equal(feedback.textContent,'Could not submit work. Try again.');
  assert.equal(calls.length,1);assert.equal(resets,0);
  const retry=form.onsubmit(event);
  assert.equal(feedback.textContent,'Submitting report…');
  language.setLanguage('uk');
  assert.equal(feedback.textContent,'Подаємо звіт…');
  assert.deepEqual(calls[1],calls[0]);
  finish({data:id});await retry;
  assert.equal(feedback.textContent,'Окремий звіт подано на погодження. Оновіть список, щоб побачити його.');
  language.setLanguage('en');
  assert.equal(feedback.textContent,'Separate report submitted for approval. Refresh the list to see it.');
  assert.equal(resets,1);assert.equal(refreshes,1);assert.equal(calls.length,2);
  assert.equal(calls[0].name,'sbuild_submit_work_report_supplement');
  assert.equal(calls[0].payload.p_source_report_id,id);
  assert.deepEqual([calls[0].payload.p_description,calls[0].payload.p_quantity,calls[0].payload.p_unit],['Робота {name} <literal>',2.125,'м²']);
});
