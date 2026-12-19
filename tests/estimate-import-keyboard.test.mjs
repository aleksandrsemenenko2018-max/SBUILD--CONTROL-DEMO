import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localizedUi } from '../modules/app-language.js';

test('an invalid worksheet returns keyboard focus to file selection without changing the draft',async()=>{
  const source = readFileSync(new URL('../modules/pdf-estimate-ui.js', import.meta.url),'utf8');
  const setup = source.match(/^const status = document\.getElementById\('pdfEstimateStatus'\);.*?(?=^const statusUi)/ms)?.[0];
  const handlers = source.match(/^csvInput\.addEventListener\('change'.*?(?=^function disposePdfRead)/ms)?.[0];
  const errors = source.match(/^const importReadErrorKeys.*?^function showEstimateImportError\(error\) \{.*?^\}/ms)?.[0];
  assert.ok(setup && errors && handlers);
  const status = {id:'pdfEstimateStatus',textContent:''};
  const doc = {activeElement:null,getElementById:()=>status};
  const control=()=>({
    attrs:new Map(),
    setAttribute(key,value){this.attrs.set(key,value);},
    getAttribute(key){return this.attrs.get(key)??null;},
    addEventListener(key,listener){this[key]=listener;},
    focus(){doc.activeElement=this;},
    set disabled(value){if(value&&doc.activeElement===this)doc.activeElement=null;},
  });
  const fileInput=control(), readButton=control(), elsewhere=control();
  const existing=[{label:'Незмінена чернетка'}];
  let parseCalls=0, release;
  fileInput.files=[{size:100,name:'invalid.xlsx',arrayBuffer:()=>new Promise(resolve=>{release=resolve;})}];
  const messages=()=>localizedUi(doc,'estimateAnalysis');
  const parser=()=>{parseCalls++;throw Error('У книзі має бути один аркуш.');};
  new Function('document','csvInput','csvImport','rows','statusUi','readEstimateXlsx',
    'let csvVersion=0,selection=0;const maxEstimateCsvBytes=2048;\n'+setup+errors+'\n'+handlers)
    (doc,fileInput,readButton,existing,messages,parser);
  readButton.focus();
  const result=readButton.click();
  assert.equal(doc.activeElement,readButton);
  const resolveFirst=release;
  await readButton.click();
  assert.equal(release,resolveFirst,'there is only one read in flight');
  resolveFirst(new ArrayBuffer(1));
  await result;
  assert.equal(parseCalls,1);
  assert.equal(status.textContent,'У книзі має бути один аркуш.');
  assert.equal(doc.activeElement,fileInput);
  assert.equal(fileInput.getAttribute('aria-describedby'),status.id);
  assert.equal(readButton.getAttribute('aria-disabled'),'false');
  readButton.focus();
  const second=readButton.click();
  elsewhere.focus();
  release(new ArrayBuffer(1));
  await second;
  assert.equal(parseCalls,2);
  assert.equal(doc.activeElement,elsewhere);
  assert.deepEqual(existing,[{label:'Незмінена чернетка'}]);
});
