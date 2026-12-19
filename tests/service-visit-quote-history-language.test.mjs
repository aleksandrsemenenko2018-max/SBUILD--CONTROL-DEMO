import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mountAppLanguage, localizedUi } from '../modules/app-language.js';

test('selected visit distinguishes empty and unavailable quote history across locale switches',async()=>{
  const source=readFileSync(new URL('../modules/service-visit-rates.js',import.meta.url),'utf8');
  const start=source.indexOf('  async function loadQuotes()');
  const end=source.indexOf('  async function refresh()',start);
  assert.ok(start>=0&&end>start);
  const attrs=new Map(), status={setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k),removeAttribute:k=>attrs.delete(k)};
  const doc={documentElement:{},addEventListener(){},querySelectorAll:s=>s==='[data-i18n]'&&attrs.has('data-i18n')?[status]:[]};
  const language=mountAppLanguage({document:doc,storage:null}),ui=localizedUi(doc,'serviceVisitRates');
  const visitSelect={value:'visit-a'},reads=[];
  let failed=false;
  const sb={from(table){
    reads.push(table);
    const request={select:()=>request,eq:(_key,id)=>{assert.equal(id,'visit-a');return request;},order:()=>request,
      then:(resolve,reject)=>Promise.resolve(failed?{error:Error('unavailable')}:{data:[]}).then(resolve,reject)};
    return request;
  }};
  const load=new Function('status','ui','visitSelect','sb',
    'const visits=new Map([["visit-a",{id:"visit-a",status:"scheduled"}]]),scope={},quoteGeneration=1,quoteForm={},clearQuotes=()=>{},loadRecognition=()=>{};\n'+source.slice(start,end)+'\nreturn loadQuotes')(status,ui,visitSelect,sb);
  const empty=load();
  language.setLanguage('en');assert.equal(status.textContent,'Loading quotes…');
  await empty;assert.equal(status.textContent,'No quotes for this visit yet.');
  language.setLanguage('ru');assert.equal(status.textContent,'Для этого выезда смет пока нет.');
  assert.equal(reads.length,2);
  failed=true;await load();assert.equal(status.textContent,'Сметы выезда недоступны.');
  language.setLanguage('uk');assert.equal(status.textContent,'Кошториси виїзду недоступні.');
  assert.deepEqual(reads,['sbuild_service_visit_quotes','sbuild_service_visit_quote_acceptances',
    'sbuild_service_visit_quotes','sbuild_service_visit_quote_acceptances']);
  assert.equal(visitSelect.value,'visit-a');
});
