import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {translateAppText} from '../modules/app-language.js';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
function between(start,end){const a=app.indexOf(start),b=app.indexOf(end,a);assert.ok(a>=0&&b>a);return app.slice(a,b);}
test('private photo feedback and captions follow language while photo metadata and raw errors remain unchanged',async()=>{
 const source=between('async function loadPhotos(){','\ne("photoProject").onchange=')+'\n'+between('e("photoUploadForm").onsubmit=','\nruleForm.onsubmit=');
 let language='en',writes=[],uploads=[],bindings=new Map(),uploadError=null;
 const t=(key,p)=>translateAppText(language,key,p);
 const redraw=()=>{for(const [node,{key,parameters}] of bindings)node.textContent=t(key,typeof parameters==='function'?parameters(t):parameters);};
 const i18n={setText(node,key,parameters){bindings.set(node,{key,parameters});redraw();},setPlainText(node,value){bindings.delete(node);node.textContent=value;}};
 function node(){return {children:[],textContent:'',append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},classList:{add(){},toggle(){}}};}
 const file={type:'image/png',size:8},photo={stage:'hidden_before_close',evidence_subject:'waterproofing',note:'Не перекладати примітку',storage_path:'P/R/original.png'};
 const selected={id:'R',status:'submitted'},form={elements:{photo:{files:[file]}},fields:{stage:'hidden_before_close',subject:'waterproofing',note:'Не перекладати примітку'},button:{},querySelector(){return this.button;},reset(){this.elements.photo.files=[];this.fields={};}};
 const nodes={photoProject:{value:'P'},photoReport:{value:'R'},photoGallery:node(),photoUploadForm:form},msg=node();
 const ruleForm={classList:{add(){},toggle(){}},elements:Object.fromEntries(['before','during','after','hidden','recheck'].map(k=>[k,{}]))};
 const sb={from(){return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:{required_during:true}};}};},
 storage:{from(){return {async upload(path,original,options){uploads.push({path,original,options});return {error:uploadError};}};}},
 async rpc(name,args){writes.push({name,args});return {data:'00000000-0000-4000-8000-000000000091'};}};
 const factory=new Function('e','msg','ruleForm','i18n','sb','document','FormData','crypto','photo','selected',source.slice(0,0)+
 'const user={id:"actor"},authEpoch=1,profile={active:true,role:"owner"},reports=[selected],photoSubjects=new Map([["waterproofing","Гідроізоляція"]]); let photoRows=[],photoRequest=0,pendingPhoto=null; const rechecks={loadManager:async()=>{}}; const closePhotoQuestions=()=>{},hideSubjectRules=()=>{},setSubjectRules=async()=>{},updateRecheck=()=>{},readReportPhotos=async()=>({data:[photo]});\n'+source+'\nreturn loadPhotos;');
 const load=factory(id=>nodes[id],msg,ruleForm,i18n,sb,{createElement:node},class {constructor(form){this.form=form;}get(key){return this.form.fields[key]??null;}},{randomUUID:()=> 'one'},photo,selected);
 await load();
 assert.equal(msg.textContent,'Photos: 1 · Before: no · During: required, not yet available · After: no · Concealed: yes');
 const row=nodes.photoGallery.children[0];
 assert.equal(row.children[0].textContent,'Concealed work before closure · Waterproofing · Не перекладати примітку');
 assert.equal(row.children[1].textContent,'View'); assert.equal(row.children[2].textContent,'Question on photo');
 language='ru';redraw();
 assert.equal(msg.textContent,'Фото: 1 · До: нет · В процессе: обязательно, ещё нет · После: нет · Скрытые: да');
 assert.equal(row.children[0].textContent,'Скрытая работа до закрытия · Гидроизоляция · Не перекладати примітку');
 const submit=()=>form.onsubmit({preventDefault(){},currentTarget:form});
 form.fields.subject='unsupported';await submit();assert.equal(msg.textContent,'Выберите вид фотодоказательства.');assert.equal(uploads.length,0);
 form.fields.subject='waterproofing';uploadError={message:'raw provider failure'};await submit();
 assert.equal(msg.textContent,'raw provider failure');language='en';redraw();assert.equal(msg.textContent,'raw provider failure');
 uploadError=null;await submit();assert.match(msg.textContent,/^Photo saved · Photos: 1/);
 assert.equal(uploads[1].original,file);assert.deepEqual(uploads[1].options,{contentType:'image/png',upsert:false});
 assert.deepEqual(writes,[{name:'sbuild_register_work_photo_v2',args:{p_report_id:'R',p_storage_path:'P/R/one.png',p_stage:'hidden_before_close',p_note:photo.note,p_subject:'waterproofing'}}]);
 language='ru';redraw();assert.match(msg.textContent,/^Фото сохранено · Фото: 1/);
});