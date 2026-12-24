import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {translateAppText} from '../modules/app-language.js';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
function between(start,end){const a=app.indexOf(start),b=app.indexOf(end,a);assert.ok(a>=0&&b>a,start);return app.slice(a,b);}
test('photo requirement and customer snapshot controls localize without repeating an approved action',async()=>{
 let language='en',bindings=new Map(),calls=[],ruleError=null,throwRule=false;
 const t=(key,p)=>translateAppText(language,key,p);
 const redraw=()=>{for(const [node,{key,parameters}] of bindings)node.textContent=t(key,typeof parameters==='function'?parameters(t):parameters);};
 const i18n={setText(node,key,parameters){bindings.set(node,{key,parameters});redraw();},setPlainText(node,value){bindings.delete(node);node.textContent=value;}};
 function node(){return {children:[],textContent:'',append(...items){this.children.push(...items);},replaceChildren(){this.children=[];}};}
 const msg=node(),customerShareStatus=node(),customerShareList=node();
 const customerShare={open:true,addEventListener(name,fn){assert.equal(name,'toggle');this.toggle=fn;}};
 const nodes={photoProject:{value:'P'},photoReport:{value:'R'},clientWeek:{value:'2026-12-21'}};
 const user={id:'actor'},profile={role:'owner',active:true},reports=[{id:'R',status:'submitted'}];
 const ruleForm={elements:{during:{disabled:false}},button:{},querySelector(){return this.button;}};
 const chosen=new Set(['before','during','hidden','recheck']);
 const entries=[{name:'Не перекладати',customer_id:'C',allowed:true},{name:'Інший',customer_id:'D',allowed:false}];
 const sb={async rpc(name,args,options){calls.push({name,args,options});
   if(name==='sbuild_set_work_photo_requirements'){if(throwRule)throw Error('synthetic disconnect');return {error:ruleError};}
   if(name==='sbuild_customer_snapshot_candidates')return {data:entries};
   if(name==='sbuild_queue_customer_report_notification')return {data:'queued-synthetic'};
   if(name==='sbuild_set_customer_snapshot_access')return {};
   throw Error(name);
 }};
 const summary=t=>({message:t('workPhotoFeedback.count',{count:'7'})});
 const loadPhotos=async()=>{i18n.setText(msg,'workPhotoFeedback.message',summary);return summary;};
 const factory=new Function('e','msg','ruleForm','i18n','sb','FormData','document','user','profile','reports','loadPhotos','customerShare','customerShareList','customerShareStatus',
 'const clientIsOwner=()=>true;let customerShareRequest=0;\n'+between('ruleForm.onsubmit=async ev=>{','\nconst clientResult=')+'\n'+between('customerShare.addEventListener("toggle",async()=>{','\nconst clientCsv='));
 factory(id=>nodes[id],msg,ruleForm,i18n,sb,class{has(k){return chosen.has(k);}}, {createElement:node},user,profile,reports,loadPhotos,customerShare,customerShareList,customerShareStatus);
 const save=()=>ruleForm.onsubmit({preventDefault(){}});
 await save();
 assert.equal(msg.textContent,'Requirements saved · Photos: 7');
 assert.deepEqual(calls[0].args,{p_report_id:'R',p_required_before:true,p_required_after:false,p_hidden_work:true,p_requires_recheck:true,p_required_during:true});
 language='ru';redraw();assert.equal(msg.textContent,'Требования сохранены · Фото: 7');assert.equal(calls.length,1);
 ruleError={message:'raw provider error'};await save();assert.equal(msg.textContent,'raw provider error');language='en';redraw();assert.equal(msg.textContent,'raw provider error');
 ruleError=null;throwRule=true;await save();assert.equal(msg.textContent,'Could not save photo requirements');
 await customerShare.toggle();
 const first=customerShareList.children[0],second=customerShareList.children[1];
 const [name,access,,notify]=first.children;
 assert.equal(name,'Не перекладати ');
 assert.equal(access.textContent,'Revoke access');assert.equal(notify.textContent,'Notify about the report in Telegram');
 assert.equal(second.children[1].textContent,'Grant access');assert.equal(second.children[3].hidden,true);
 await notify.onclick();
 assert.equal(customerShareStatus.textContent,'Notification added to the queue.');
 language='ru';redraw();assert.equal(notify.textContent,'Сообщить об отчёте в Telegram');
 assert.equal(access.textContent,'Отозвать доступ');assert.equal(customerShareStatus.textContent,'Уведомление добавлено в очередь.');
 assert.equal(notify.disabled,true);
 assert.deepEqual(calls.filter(c=>c.name==='sbuild_queue_customer_report_notification').map(c=>c.args),[
   {p_project_id:'P',p_week_start:'2026-12-21',p_customer_id:'C',p_confirm:true}]);
 assert.equal(calls.filter(c=>c.name==='sbuild_set_customer_snapshot_access').length,0);
});
