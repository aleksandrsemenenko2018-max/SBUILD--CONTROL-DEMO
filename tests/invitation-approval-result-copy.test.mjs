import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';

async function verifyApprovalLanguage(app,mountLanguage,assert){
 const marker='$("loadApprovals").onclick=',handler=app.indexOf(marker);
 const start=app.lastIndexOf('let approvalListRequest=0;',handler),end=app.indexOf('\n',handler);
 assert.ok(start>=0&&end>start);
 const make=()=>({children:[],attributes:new Map(),childElementCount:0,
   append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},
   setAttribute(k,v){this.attributes.set(k,v);},getAttribute(k){return this.attributes.get(k)??null;}});
 const nodes={loadApprovals:make(),approvalList:make(),status:make()};
 nodes.loadApprovals.click=()=>nodes.loadApprovals.onclick();
 const doc={documentElement:{},addEventListener(){},createElement:make,
   querySelectorAll(selector){return selector==='[data-i18n]'&&nodes.status.getAttribute('data-i18n')?[nodes.status]:[];}};
 const i18n=mountLanguage({document:doc,storage:null});
 let pending=['A','B','C'].map(id=>({user_id:id,requested_name:id,requested_role:'worker'}));
 const decisions=[];
 const sb={functions:{async invoke(_name,{body}){
  if(body.action==='list')return {data:{requests:[...pending]}};
  decisions.push([body.action,body.user_id]);
  pending=pending.filter(row=>row.user_id!==body.user_id);
  const statuses={A:'approved',B:'rejected',C:'unknown'};
  return {data:{status:statuses[body.user_id]}};
 }}};
 new Function('$','sb','document','err','i18n','status',app.slice(start,end))(
  id=>nodes[id],sb,doc,error=>assert.fail(String(error)),i18n,value=>{nodes.status.textContent=value;}
 );
 await nodes.loadApprovals.click();
 await nodes.approvalList.children[0].children[1].onclick();
 assert.equal(nodes.status.textContent,'Заявку погоджено.');
 i18n.setLanguage('ru');
 assert.equal(nodes.status.textContent,'Заявка одобрена.');
 await nodes.approvalList.children[0].children[2].onclick();
 assert.equal(nodes.status.textContent,'Заявка отклонена.');
 i18n.setLanguage('en');
 assert.equal(nodes.status.textContent,'Request declined.');
 await nodes.approvalList.children[0].children[1].onclick();
 assert.equal(nodes.status.textContent,'The decision was not confirmed.');
 i18n.setLanguage('uk');
 assert.equal(nodes.status.textContent,'Рішення щодо заявки не підтверджено.');
 assert.deepEqual(decisions,[['approve','A'],['reject','B'],['approve','C']]);
}

test('invitation decisions update language in place and unknown is never a success',async()=>{
 await verifyApprovalLanguage(readFileSync(new URL('../app.html',import.meta.url),'utf8'),mountAppLanguage,assert);
});
