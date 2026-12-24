import assert from 'node:assert/strict';
import test from 'node:test';
import { localizedUi, mountAppLanguage } from '../modules/app-language.js';
import { readFile } from 'node:fs/promises';

test('re-reading the same PDF withdraws the previous classification offer before extraction', async () => {
  const source = await readFile(new URL('../modules/pdf-estimate-ui.js', import.meta.url), 'utf8');
  const start = source.indexOf('export function mountPlanClassification');
  const end = source.indexOf('export function mountProjectEstimateImports', start);
  const readStart = source.indexOf('analyse.disabled = true;');
  const readEnd = source.indexOf("showUnappliedPdfStatus('readingPdf');", readStart);
  assert.ok(start >= 0 && end > start && readStart >= 0 && readEnd > readStart);
  const listeners = new Map();
  const pdfInput = {
    addEventListener(type, callback) { listeners.set(type, callback); },
    dispatchEvent(event) { listeners.get(event.type)?.(); }
  };
  function element() {
    return { children: [], dataset: {}, value: '', checked: false, disabled: false,
      addEventListener() {}, replaceChildren() { this.children = []; }, append(...values) { this.children.push(...values); } };
  }
  const lines = element(), result = element(), submit = element(), form = element();
  form.elements = { project: element(), consent: element() };
  form.querySelector = () => submit;
  const panel = { querySelector(selector) { return selector === 'form' ? form : selector.includes('lines') ? lines : result; } };
  const document = { getElementById: () => panel, createElement: element };
  const mount = new Function('document', 'pdfInput', 'rows', 'sourceReferences', 'localizedUi',
    source.slice(start,end).replace('export function','function') +
    '\nmountPlanClassification(() => assertUnreachable()); function assertUnreachable() { throw Error("Unexpected AI invocation"); }');
  mount(document,pdfInput,[{page:1,source:'Synthetic previous row'}],[],localizedUi);
  pdfInput.dispatchEvent(new Event('sbuild:pdf-read'));
  assert.equal(lines.children.length,1);
  form.elements.consent.checked = true;
  result.textContent = 'Previous classification';
  new Function('analyse','pdfInput', source.slice(readStart,readEnd))({},pdfInput);
  assert.equal(lines.children.length,0);
  assert.equal(result.textContent,'');
  assert.equal(form.elements.consent.checked,false);
  assert.equal(submit.disabled,true);
});

test('classification repaints pending, results and retry messages without resending or changing source text', async () => {
  const source = await readFile(new URL('../modules/pdf-estimate-ui.js', import.meta.url), 'utf8');
  const start=source.indexOf('export function mountPlanClassification');
  const end=source.indexOf('export function mountProjectEstimateImports',start);
  const nodes=[];
  function element() {
    const attrs=new Map();
    const e={children:[],events:{},dataset:{},value:'',checked:false,textContent:'',
      get childElementCount(){return this.children.length;},
      getAttribute:key=>attrs.get(key),setAttribute:(key,value)=>attrs.set(key,value),removeAttribute:key=>attrs.delete(key),
      addEventListener(k,f){this.events[k]=f;},replaceChildren(...v){this.children=v;},append(...v){this.children.push(...v);},
      querySelectorAll(){return this.children.map(label=>label.children[0]).filter(box=>box.checked);}};
    nodes.push(e);
    return e;
  }
  const project=element(), consent=element(), result=element(), lines=element(), submit=element(), form=element(), input=element();
  form.elements={project,consent};
  form.querySelector=()=>submit;
  const document={documentElement:{},addEventListener(){},createElement:element,getElementById:()=>panel,
    querySelectorAll(selector){return selector==='[data-i18n]'?nodes.filter(e=>e.getAttribute('data-i18n')):[];}};
  const panel={ownerDocument:document,querySelector:k=>k==='form'?form:k.includes('lines')?lines:result};
  const language=mountAppLanguage({document,storage:null});
  const title='Введено власником: <wall>';
  const sourceRow={page:2,source:title};
  const calls=[];
  let reply;
  const code=source.slice(start,end).replace('export function','function');
  const mount=new Function('document','pdfInput','rows','sourceReferences','localizedUi',code+'\nreturn mountPlanClassification;');
  mount(document,input,[sourceRow],[],localizedUi)(payload=>{calls.push(payload);return new Promise(r=>reply=r);});
  input.events['sbuild:pdf-read']();
  project.value='project-a';
  const box=lines.children[0].children[0];
  box.checked=true;
  const submitAction=()=>form.events.submit({preventDefault(){}});
  await submitAction();
  language.setLanguage('en');
  assert.equal(result.textContent,'Choose a project, select lines and confirm sending them.');
  assert.equal(calls.length,0);
  consent.checked=true;
  const first=submitAction();
  assert.equal(result.textContent,'Classifying selected lines…');
  language.setLanguage('ru');
  assert.equal(result.textContent,'Классифицируем выбранные строки…');
  assert.equal(calls.length,1);
  reply({data:{items:[{page:2,text:title,category:'painting'}]}});
  await first;
  language.setLanguage('en');
  assert.equal(result.textContent,'Page 2 · painting · '+title);
  assert.equal(box.value,title);
  assert.equal(box.checked,true);
  assert.equal(consent.checked,true);
  assert.equal(project.value,'project-a');
  assert.deepEqual(calls,[{projectId:'project-a',lines:[{page:2,text:title}]}]);
  const retry=submitAction();
  reply({error:new Error('synthetic raw provider detail')});
  await retry;
  language.setLanguage('uk');
  assert.equal(result.textContent,'Серверна класифікація недоступна.');
  assert.equal(submit.disabled,false);
  assert.equal(calls.length,2);
});
