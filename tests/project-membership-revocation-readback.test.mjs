import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localizedUi } from '../modules/app-language.js';

async function verifyCurrentMembershipReadBack(mount,assert) {
 const selectors=()=>({value:'',options:[],replaceChildren(...options){this.options=options;this.value=options[0]?.value??'';},add(x){this.options.push(x);}});
 const project=selectors(),member=selectors(),reason={value:''},submit={disabled:false},status={textContent:''};
 const form={elements:{project,member,reason},reset(){project.value=member.value=reason.value='';},querySelector(){return submit;}};
 const panel={open:false,ownerDocument:{},querySelector(selector){return selector==='form'?form:status;}};
 const owner={actor:'owner',projects:[{id:'A',name:'Object A'},{id:'B',name:'Object B'}]};
 const requests=[];
 let forA=[{member_id:'worker',full_name:'Worker'}];
 const forB=[{member_id:'worker',full_name:'Worker'}];
 const db={async rpc(method,input){
  requests.push([method,input]);
  if(method==='sbuild_project_revocation_candidates')return {data:input.p_project_id==='A'?forA:forB};
  return {data:input.p_operation_id};
 }};
 const scope=mount(db,panel,()=>owner);
 await scope.sync();
 panel.open=true;await scope.sync();
 project.value='A';await scope.sync();
 member.value='worker';reason.value='project work ends';
 await form.onsubmit({preventDefault(){}});
 assert.match(status.textContent,/учасник ще є у списку цього об’єкта/u);
 assert.doesNotMatch(status.textContent,/Доступ до об’єкта відкликано/u);
 assert.equal(project.value,'A');
 assert.equal(member.options.some(o=>o.value==='worker'),true);
 assert.equal(requests.filter(([name])=>name==='sbuild_revoke_project_membership').length,1);
 project.value='B';await scope.sync();
 assert.equal(status.textContent,'');
 assert.equal(member.options.some(o=>o.value==='worker'),true);
 project.value='A';await scope.sync();
 member.value='worker';reason.value='new explicitly confirmed operation';
 forA=[];
 await form.onsubmit({preventDefault(){}});
 assert.equal(status.textContent,'Доступ до об’єкта відкликано.');
 assert.equal(member.options.some(o=>o.value==='worker'),false);
}

test('membership acknowledgement is not reported as current revocation while the member remains on the read-back roster',async t=>{
 const source=readFileSync(new URL('../modules/project-membership-revocation.js',import.meta.url),'utf8');
 let sequence=0;
 const priorOption=globalThis.Option;
 const FixtureOption=class {constructor(text,value){this.text=text;this.textContent=text;this.value=value;}};
 globalThis.Option=FixtureOption;
 t.after(()=>{if(priorOption===undefined)delete globalThis.Option;else globalThis.Option=priorOption;});
 const mount=new Function('Option','window','crypto','localizedUi',source.replace("import { localizedUi } from './app-language.js';\n",'').replace('export ','')+'\nreturn mountProjectMembershipRevocation;')(
   FixtureOption,{confirm:()=>true},{randomUUID:()=> '00000000-0000-4000-8000-'+String(++sequence).padStart(12,'0')},localizedUi,
 );
 await verifyCurrentMembershipReadBack(mount,assert);
});
