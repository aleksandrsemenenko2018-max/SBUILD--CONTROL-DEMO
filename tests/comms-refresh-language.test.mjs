import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {translateAppText} from '../modules/app-language.js';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
test('contact/request read failure localizes and explicit retry refreshes once without a language-triggered request',async()=>{
 const first=app.indexOf('async function sbuildLoadComms(){'),last=app.indexOf('\nlet sbuildCommsUser=',first);
 assert.ok(first>=0&&last>first);
 const source=app.slice(first,last);
 let language='en',failure=true,contactReads=0,questionReads=0;
 const t=(key,p)=>translateAppText(language,key,p);
 const bindings=new Map();
 const redraw=()=>{for(const [node,key] of bindings)node.textContent=t(key);};
 const i18n={setText(node,key){bindings.set(node,key);redraw();}};
 function make(tag){return {tag,children:[],textContent:'',attrs:{},disabled:false,classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v;},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];}};}
 const nodes=Object.fromEntries(['sbuildObjectNav','sbuildContactProject','sbuildQuestionProject','sbuildBotSetup','sbuildContactForm'].map(id=>[id,make('div')]));
 nodes.sbuildObjectNav.after=feedback=>{nodes[feedback.id]=feedback;};
 const fakeContacts=async()=>{contactReads++;return failure?{error:{message:'synthetic network error'}}:{data:[]};};
 const sb={from(table){assert.equal(table,'sbuild_questions');return {select(){return this;},order(){return this;},async limit(){questionReads++;return {data:[]};}};}};
 const factory=new Function('$','document','i18n','sb','fetchProjectContacts',
 'const user={id:"actor"},profile={role:"owner",active:true},projects=[];let sbuildCommsUser="actor",sbuildCommsRevision=0,sbuildContacts=[],sbuildQuestions=[],sbuildSelectedProject=null;const sbuildTelegramSends=new Map();const sbuildInitCompactNav=()=>{},sbuildUpdateRecipients=()=>{},sbuildRenderContacts=()=>{},sbuildRenderQuestions=async()=>{},sbuildRenderProjectNav=()=>{};\n'+source+'\nreturn sbuildLoadComms;');
 const load=factory(id=>nodes[id],{createElement:make},i18n,sb,fakeContacts);
 assert.equal(await load(),false);
 const feedback=nodes.sbuildCommsFeedback,[message,retry]=feedback.children;
 assert.equal(message.attrs.role,'status');
 assert.equal(message.textContent,'Could not refresh contacts or requests.');
 assert.equal(retry.textContent,'Refresh contacts and requests');
 assert.deepEqual([contactReads,questionReads],[1,1]);
 language='ru';redraw();
 assert.equal(feedback.children[1],retry);
 assert.equal(message.textContent,'Не удалось обновить контакты или обращения.');
 assert.equal(retry.textContent,'Обновить контакты и обращения');
 assert.equal(retry.disabled,false);
 assert.deepEqual([contactReads,questionReads],[1,1]);
 failure=false;await retry.onclick();
 assert.equal(retry.disabled,true);
 assert.deepEqual([contactReads,questionReads],[2,2]);
 assert.deepEqual(feedback.children,[]);
});
