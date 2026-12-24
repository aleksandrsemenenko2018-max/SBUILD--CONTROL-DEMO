import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localConstructionAnswer, mountLocalConstructionHelper } from '../modules/local-construction-helper.js';
import { mountAppLanguage } from '../modules/app-language.js';

test('local helper refuses financial requests without echoing the query or producing figures', () => {
  for (const query of ['Ціна матеріалу CT 17 500 грн', 'Покажи зарплату бригади', 'How much profit in USD?',
    'Маржа по CT17', 'Оплата за матеріал 98765', 'Сколько стоит CT17?',
    'Нужна смета на CT 17', 'Скільки коштує CL 51?', 'Розцінка CT 17',
    'Аванс по CL 51', 'How much does CT17 cost?', 'Show payroll for CL 51']) {
    assert.deepEqual(localConstructionAnswer(query), { kind: 'blocked' });
  }
});

test('returns only verified static material or documented compatibility sources', () => {
  const material = localConstructionAnswer('Як застосувати CT17?');
  assert.equal(material.kind, 'source');
  assert.match(material.text, /Ceresit CT 17/u);
  assert.match(material.href, /^https:/u);
  const pair = localConstructionAnswer('Чи сумісні CT 17 і CL 51?');
  assert.equal(pair.kind, 'source');
  assert.match(pair.text, /Ceresit вказує CT 17/u);
  assert.deepEqual(localConstructionAnswer('Чи сумісні CT 17 і Rotband?'), { kind: 'unknown' });
  assert.deepEqual(localConstructionAnswer('Потрібен розмір невідомого креслення 100 мм'), { kind: 'unknown' });
});

test('the light Baumit MPI 25 L variant never receives the standard MPI 25 directions', () => {
  assert.equal(localConstructionAnswer('Як застосувати Baumit MPI 25?').kind,'source');
  assert.deepEqual(localConstructionAnswer('Як застосувати Baumit MPI 25 L?'),{kind:'unknown'});
  assert.deepEqual(localConstructionAnswer('Baumit MPI25L для стін'),{kind:'unknown'});
});

test('documented pair never answers for an unverified third product or substrate', () => {
  for (const query of [
    'Чи сумісні CT 17 і CL 51 та QA Mix 99?',
    'Чи сумісні CT 17 і CL 51 на старій фарбі?',
  ]) assert.deepEqual(localConstructionAnswer(query), { kind: 'unknown' });
  const answer = localConstructionAnswer('Are Ceresit CT 17 and Ceresit CL 51 compatible?');
  assert.equal(answer.kind, 'source');
  assert.match(answer.href, /^https:\/\//);
});

test('the CR 66 and CL 152 sequence uses the documented system and not the CL 51 wait', () => {
  const product = localConstructionAnswer('CR 66');
  assert.equal(product.kind, 'source');
  assert.match(product.text, /мокрим по мокрому/);
  assert.match(product.text, /не замінюйте B водою/);
  const pair = localConstructionAnswer('Чи сумісні CR 66 і CL 152?');
  assert.equal(pair.kind, 'source');
  assert.match(pair.text, /перший шар і накрийте другим/);
  assert.match(pair.href, /ceresit-cl-152/);
  assert.deepEqual(localConstructionAnswer('Чи сумісні CR 65 і CL 152?'), {kind:'unknown'});
});

test('a partial product-name match never substitutes its instructions for another manufacturer or use', () => {
  for (const query of ['Knauf CR 66', 'Як застосувати QA-Mix CR66?', 'Чи можна застосувати CR 66 на старій фарбі?']) {
    assert.deepEqual(localConstructionAnswer(query), { kind: 'unknown' });
  }
  assert.equal(localConstructionAnswer('Як застосувати Ceresit CR 66?').kind, 'source');
});

test('a manufacturer case study does not certify that two materials are compatible on another site',async()=>{
 const {checkMaterialPair}=await import('../modules/material-reference.js');
 const example=checkMaterialPair('ct190','ct325');
 assert.equal(example.state,'example');
 assert.deepEqual(checkMaterialPair('ct325','ct190'),example);
 assert.match(example.text,/не підтверджує сумісність/u);
 assert.match(example.source,/\/objects\/tserkvi-kovcheg\.html$/u);
 assert.deepEqual(localConstructionAnswer('Чи сумісні CT 190 і CT 325?'),{kind:'unknown'});
});


test('editing a new help question clears the previous answer before submission', () => {
  const question = { value: '', addEventListener(event, handler) { this[event] = handler; } };
  const form = { elements: { question } };
  const answer = { textContent: '', parts: [], replaceChildren() { this.textContent = ''; this.parts = []; },
    append(...parts) { this.parts.push(...parts); }, ownerDocument: { createElement: () => ({}) } };
  const ownerLog = { querySelector: () => ({ replaceChildren() {} }) };
  const panel = { querySelector: selector => ({ form, '[data-helper-answer]': answer,
    '[data-helper-owner-log]': ownerLog })[selector] };
  const db = { rpc() { throw new Error('A local material lookup does not call the server'); } };
  const helper = mountLocalConstructionHelper(db, panel, () => ({ actor: 'worker', project: 'project', owner: false }));
  helper.sync();
  panel.open = true;
  question.value = 'Як застосувати CT17?';
  form.onsubmit({ preventDefault() {} });
  assert.match(answer.textContent, /Ceresit CT 17/u);
  question.value = 'Інший матеріал';
  question.input?.();
  assert.equal(answer.textContent, '');
  assert.equal(question.value, 'Інший матеріал');
});

test('exact source query resolves a longer SKU without substituting the shorter name', () => {
  const finish = localConstructionAnswer('Технічний лист для Knauf Rotband Finish');
  const plaster = localConstructionAnswer('Технічний лист для Knauf Rotband');
  assert.equal(finish.kind, 'source');
  assert.match(finish.href, /ef516514-9266-48cb-8cb3-79eee4291a50/u);
  assert.equal(plaster.kind, 'source');
  assert.notEqual(plaster.href, finish.href);
  assert.equal(localConstructionAnswer('Технічний лист для Knauf Rotband Finish Pro').kind, 'unknown');
  assert.equal(localConstructionAnswer('Ціна Knauf Rotband Finish').kind, 'blocked');
});

test('an explicit unknown SKU documentation request can point to an official catalog, never a confirmed sheet', () => {
  const portalNote = 'Точний продукт не підтверджено в локальному довіднику. Офіційний каталог виробника; це не перевірений технічний лист.';
  for (const [query, url] of [
    ['Технічний лист для Ceresit QA Mix 99','https://www.ceresit.ua/documents.html'],
    ['Technical data sheet for Mapei QA Mix 99','https://www.mapei.com/ua/uk/materialy-i-tekhnichni-rishennia/spysok-materialiv'],
    ['Технический лист для Капарол QA Mix 99','https://www.caparol.ua/produkti'],
  ]) assert.deepEqual(localConstructionAnswer(query), {kind:'portal',text:portalNote,href:url});
  for (const query of ['Технічний лист для Ceresit','Технічний лист для Ceresit Sika QA Mix 99','Технічний лист для Ceresit QA Mix 99 @external','Технічний лист для Ceresit Ceresit QA Mix 99','Як застосувати Ceresit QA Mix 99?','Чи сумісні Ceresit QA Mix 99 та Sika QA 10'])
    assert.deepEqual(localConstructionAnswer(query), {kind:'unknown'});
});

test('helper localizes app feedback and audit captions without reviving stale text or changing advice',async()=>{
 const nodes=[];const doc={documentElement:{},createElement(){const attrs=new Map();let raw='';const e={children:[],ownerDocument:this,get childElementCount(){return this.children.filter(x=>typeof x!=='string').length;},get textContent(){return raw+this.children.map(x=>typeof x==='string'?x:x.textContent).join('');},set textContent(v){raw=String(v);this.children=[];},append(...items){this.children.push(...items);},replaceChildren(...items){raw='';this.children=items;},setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k)??null;},removeAttribute(k){attrs.delete(k);}};nodes.push(e);return e;},querySelectorAll(sel){const attr=sel.match(/^\[([^\]]+)\]$/)?.[1];return attr?nodes.filter(e=>e.getAttribute(attr)!=null):[];},addEventListener(){},removeEventListener(){}};
 const i18n=mountAppLanguage({document:doc,storage:null});
 const question={value:'',addEventListener(k,fn){this[k]=fn;}},form={elements:{question}},answer=doc.createElement(),recent=doc.createElement(),logStatus=doc.createElement();
 const ownerLog={open:false,querySelector:s=>s==='ol'?recent:logStatus},panel={querySelector:s=>s==='form'?form:s==='[data-helper-answer]'?answer:ownerLog};const calls=[];
 const db={rpc:async(name,args)=>{calls.push({name,args});return name==='sbuild_owner_financial_question_blocks'?{data:[{project_id:'q-project',event_minute:'2026-01-01T12:00:00Z'}]}:{data:true};}};
 const helper=mountLocalConstructionHelper(db,panel,()=>({actor:'q-owner',project:'q-project',owner:true,role:'owner'}));helper.sync();panel.open=true;
 const submit=t=>{question.value=t;form.onsubmit({preventDefault(){}});};
 submit('Невідомий матеріал QA Mix 99');i18n.setLanguage('en');assert.equal(answer.textContent,'The reference has no verified answer to this request.');
 question.value='Як застосувати CT17?';question.input();i18n.setLanguage('ru');assert.equal(answer.textContent,'');
 const known=localConstructionAnswer(question.value);submit(question.value);i18n.setLanguage('en');assert.equal(answer.textContent,known.text+' Source');assert.equal(answer.children.find(x=>typeof x!=='string').href,known.href);
 submit('Ціна CT17');assert.equal(answer.textContent,'Financial data is available in the finance workspace according to your permissions.');
 await Promise.resolve();await Promise.resolve();ownerLog.open=true;ownerLog.ontoggle();assert.equal(logStatus.textContent,'Loading records…');
 await Promise.resolve();await Promise.resolve(); const time=new Intl.DateTimeFormat('uk-UA',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Kyiv'}).format(new Date('2026-01-01T12:00:00Z'));
 i18n.setLanguage('ru');assert.equal(recent.textContent,time+' · Финансовый вопрос заблокирован');
 assert.deepEqual(calls,[{name:'sbuild_record_blocked_financial_question',args:{p_project_id:'q-project'}},{name:'sbuild_owner_financial_question_blocks',args:{p_project_id:'q-project'}}]);
});
