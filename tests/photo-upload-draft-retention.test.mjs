import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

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
  new Function('e','FormData','crypto','sb','msg','loadPhotos',`
    const user={id:'actor'},authEpoch=1,reports=[{id:'report-A'}],photoSubjects=new Set();
    let pendingPhoto=null;
    ${source}
  `)(get,formData,{randomUUID:()=>String(++serial)},sb,msg,async()=>{msg.textContent='список';});
  const first={type:'image/png',size:8}, replacement={type:'image/png',size:9};
  form.elements.photo.files=[first];form.fields={stage:'after',note:'старе фото'};
  const submit=()=>form.onsubmit({preventDefault(){},currentTarget:form});
  const pending=submit();
  await Promise.resolve();
  project.value='B';report.value='report-B';project.value='A';report.value='report-A';
  form.elements.photo.files=[replacement];form.fields={stage:'after',note:'нова нотатка'};
  msg.textContent='нове фото ще не надіслано';
  resolve({error:null});
  await pending;
  assert.equal(writes[0].p_report_id,'report-A');
  assert.equal(writes[0].p_note,'старе фото');
  assert.equal(form.elements.photo.files[0],replacement);
  assert.equal(form.fields.note,'нова нотатка');
  assert.equal(form.resets,0);
  assert.equal(msg.textContent,'нове фото ще не надіслано');
  const current=submit();
  await Promise.resolve();
  resolve({error:null});
  await current;
  assert.equal(writes[1].p_note,'нова нотатка');
  assert.equal(form.resets,1);
  assert.match(msg.textContent,/^Фото збережено/);
});
