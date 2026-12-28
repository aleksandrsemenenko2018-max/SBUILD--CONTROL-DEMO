const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
test('owner entry points retain the scoped decision identifier',async()=>{
 for(const name of ['director.html','index.html']){
  const handler=readFileSync(name,'utf8').split('\n').find(l=>l.startsWith('$("loadApprovals").onclick='));
  const element=()=>({children:[],append(child){this.children.push(child)},replaceChildren(...children){this.children=children},click(){}});
  const ui={loadApprovals:element(),approvalList:element()};
  const row={user_id:'applicant',request_id:'request',project_id:'project',requested_name:'Fixture',requested_role:'worker',ends_at:'2099-01-01T12:00:00Z'};
  const calls=[];
  const sb={functions:{invoke:async(route,{body})=>{
   assert.equal(route,'sbuild-approvals');calls.push(body);
   return {data:body.action==='list'?{requests:[row]}:{status:'approved'}};
  }}};
  Function('$','sb','document','err','status',handler)(id=>ui[id],sb,{createElement:element},assert.fail,()=>{});
  await ui.loadApprovals.onclick();
  const [label,approve]=ui.approvalList.children[0].children;
  assert.match(label.textContent,/applicant.*project.*2099/);
  await approve.onclick();
  assert.deepEqual(calls[1],{action:'approve',user_id:'applicant',request_id:'request'});
 }
});
