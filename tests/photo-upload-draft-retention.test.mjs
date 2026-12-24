import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { translateAppText } from '../modules/app-language.js';
const i18n={
  setText(node,key,params){const t=(key,p)=>translateAppText('uk',key,p);node.textContent=t(key,typeof params==='function'?params(t):params);},
  setPlainText(node,value){node.textContent=value;}
};

const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const start=app.indexOf('e("photoUploadForm").onsubmit=async ev=>{');
const end=app.indexOf('ruleForm.onsubmit=async ev=>{',start);
const source=app.slice(start,end);

test('a delayed photo acknowledgement cannot clear a replacement draft after changing projects', async () => {
  const form={elements:{photo:{files:[]}},fields:{},button:{},resets:0,querySelector(){return this.button;},
    reset(){this.resets++;this.elements.photo.files=[];this.fields={};}};
  const project={value:'A'},report={value:'report-A'},msg={textContent:''},writes=[];
  const get=id=>({photoUploadForm:form,photoProject:project,photoReport:report})[id];
  const formData=class {constructor(x){this.fields=x.fields;}get(key){return this.fields[key]??null;}};
  let resolve, serial=0;
  const sb={storage:{from:()=>({upload:async()=>({error:null})})},
    rpc(_name,args){writes.push(args);return new Promise(r=>{resolve=r;});}};
  new Function('e','FormData','crypto','sb','msg','loadPhotos','i18n',`
    const user={id:'actor'},authEpoch=1,reports=[{id:'report-A'}],photoSubjects=new Set();
    let pendingPhoto=null;
    ${source}
  `)(get,formData,{randomUUID:()=>String(++serial)},sb,msg,async()=>{msg.textContent='список';},i18n);
  const first={type:'image/png',size:8}, replacement={type:'image/png',size:9};
  form.elements.photo.files=[first];form.fields={stage:'after',note:'старе фото'};
  const submit=()=>form.onsubmit({preventDefault(){},currentTarget:form});
  const pending=submit();
  await Promise.resolve();
  project.value='B';report.value='report-B';project.value='A';report.value='report-A';
  form.elements.photo.files=[replacement];form.fields={stage:'after',note:'нова нотатка'};
  msg.textContent='нове фото ще не надіслано';
  resolve({data:'00000000-0000-4000-8000-000000000091',error:null});
  await pending;
  assert.equal(writes[0].p_report_id,'report-A');
  assert.equal(writes[0].p_note,'старе фото');
  assert.equal(form.elements.photo.files[0],replacement);
  assert.equal(form.fields.note,'нова нотатка');
  assert.equal(form.resets,0);
  assert.equal(msg.textContent,'нове фото ще не надіслано');
  const current=submit();
  await Promise.resolve();
  resolve({data:'00000000-0000-4000-8000-000000000091',error:null});
  await current;
  assert.equal(writes[1].p_note,'нова нотатка');
  assert.equal(form.resets,1);
  assert.match(msg.textContent,/^Фото збережено/);
});

test('ordinary photo registration waits for a confirmed ID and explicit retry reuses one path',async()=>{
  const selected={type:'image/png',size:8};
  const form={elements:{photo:{files:[selected]}},fields:{stage:'after',note:'синтетичне фото'},button:{},resets:0,
    querySelector(){return this.button;},reset(){this.resets++;this.elements.photo.files=[];this.fields={};}};
  const project={value:'A'},report={value:'report-A'},msg={textContent:''},stored=[],registered=new Set(),writes=[];
  const e=id=>({photoUploadForm:form,photoProject:project,photoReport:report})[id];
  const formData=class {constructor(x){this.fields=x.fields;}get(key){return this.fields[key]??null;}};
  let serial=0,reads=0;
  const sb={storage:{from:()=>({upload:async path=>{stored.push(path);return {error:null};}})},
    async rpc(_name,args){
      writes.push(args);
      registered.add(args.p_storage_path);
      return {data:writes.length===1?null:'00000000-0000-4000-8000-000000000091',error:null};
    }};
  new Function('e','FormData','crypto','sb','msg','loadPhotos','i18n',`
    const user={id:'actor'},authEpoch=1,reports=[{id:'report-A'}],photoSubjects=new Set();
    let pendingPhoto=null;
    ${source}
  `)(e,formData,{randomUUID:()=>String(++serial)},sb,msg,async()=>{reads++;msg.textContent='список';},i18n);
  const submit=()=>form.onsubmit({preventDefault(){},currentTarget:form});
  await submit();
  assert.match(msg.textContent,/Сервер не підтвердив запис фото/);
  assert.doesNotMatch(msg.textContent,/Фото збережено/);
  assert.equal(form.resets,0);
  assert.equal(form.elements.photo.files[0],selected);
  assert.equal(reads,0);
  assert.equal(writes.length,1);
  await submit();
  assert.deepEqual(writes[1],writes[0]);
  assert.equal(stored.length,1);
  assert.equal(registered.size,1);
  assert.equal(form.resets,1);
  assert.equal(reads,1);
  assert.match(msg.textContent,/^Фото збережено/);
});
