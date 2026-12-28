import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function verifyApprovalListReadOrder(app,assert){
 const marker='$("loadApprovals").onclick=';
 const handler=app.indexOf(marker);
 const sequence=app.lastIndexOf('let approvalListRequest=0;',handler);
 const start=sequence>=0?sequence:handler,end=app.indexOf('\n',handler);
 assert.ok(start>=0&&end>start);
 const make=()=>({children:[],append(...nodes){this.children.push(...nodes);},
   replaceChildren(...nodes){this.children=nodes;},setAttribute(name,value){this[name]=value;}});
 const nodes={loadApprovals:make(),approvalList:make()};
 let latestList;
 nodes.loadApprovals.click=()=>latestList=nodes.loadApprovals.onclick();
 const candidate={request_id:'synthetic-request',user_id:'synthetic-worker',requested_name:'Worker awaiting approval',requested_role:'worker'};
 let listReads=0,approveCalls=0,release;
 const held=new Promise(resolve=>{release=resolve;});
 const notices=[];
 const sb={functions:{async invoke(name,{body}){
  assert.equal(name,'sbuild-approvals');
  if(body.action==='list'){
   listReads++;
   if(listReads===2)return held;
   return {data:{requests:listReads===1?[candidate]:[]}};
  }
  assert.equal(body.action,'approve');
  assert.equal(body.user_id,candidate.user_id);assert.equal(body.request_id,candidate.request_id);
  approveCalls++;
  return {data:{status:'approved'}};
 }}};
 new Function('$','sb','document','err','i18n',app.slice(start,end))(
  id=>nodes[id],sb,{createElement:make},error=>assert.fail(String(error)),{setText:(node,key)=>{if(node)node.copyKey=key;else notices.push(key);}}
 );
 await nodes.loadApprovals.click();
 const approve=nodes.approvalList.children[0].children[1];
 const stale=nodes.loadApprovals.click();
 await approve.onclick();
 await latestList;
 const [empty]=nodes.approvalList.children;
 assert.equal(nodes.approvalList.children.length,1);
 assert.equal(empty.role,'status');
 assert.equal(empty.copyKey,'invitationDecision.emptyList');
 release({data:{requests:[candidate]}});
 await stale;
 assert.deepEqual(nodes.approvalList.children,[empty]);
 assert.equal(approveCalls,1);
 assert.equal(listReads,3);
 assert.deepEqual(notices,['invitationDecision.approved']);
}

test('late invitation list read does not revive an already processed invitation approval',async()=>{
 await verifyApprovalListReadOrder(readFileSync(new URL('../app.html',import.meta.url),'utf8'),assert);
});
