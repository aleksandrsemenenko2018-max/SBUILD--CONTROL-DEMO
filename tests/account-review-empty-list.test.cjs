const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');

test('owner account review distinguishes populated, explicitly empty and unavailable lists',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../app.html'),'utf8');
  const start=source.indexOf('let approvalListRequest=0;');
  const end=source.indexOf('\n// v26: project contacts',start);
  assert.ok(start>=0&&end>start);
  const element=()=>({children:[],append(...nodes){this.children.push(...nodes);},
    replaceChildren(...nodes){this.children=nodes;},setAttribute(name,value){this[name]=value;}});
  const nodes={loadApprovals:element(),approvalList:element()};
  const fixtureError=Error('synthetic list unavailable');
  const errors=[];
  let result={data:{requests:[{requested_name:'QA Member',requested_role:'worker'}]}};
  const db={functions:{async invoke(route,input){
    assert.equal(route,'sbuild-approvals');
    assert.deepEqual(input,{body:{action:'list'}});
    if(result instanceof Error)throw result;
    return result;
  }}};
  Function('$','document','sb','i18n','err',source.slice(start,end))(
    id=>nodes[id],{createElement:element},db,{setText:(node,key)=>{node.copyKey=key;}},error=>errors.push(error));
  await nodes.loadApprovals.onclick();
  assert.equal(nodes.approvalList.children[0].children[0].textContent,'QA Member · worker ');
  assert.equal(nodes.approvalList.children[0].copyKey,undefined);
  for(const failure of [{error:fixtureError},fixtureError,{data:null}]){
    result=failure;
    await nodes.loadApprovals.onclick();
    assert.equal(nodes.approvalList.children.length,1);
    assert.equal(nodes.approvalList.children[0].role,'status');
    assert.equal(nodes.approvalList.children[0].copyKey,'invitationDecision.unavailableList');
  }
  result={data:{requests:[]}};
  await nodes.loadApprovals.onclick();
  assert.equal(nodes.approvalList.children.length,1);
  assert.equal(nodes.approvalList.children[0].role,'status');
  assert.equal(nodes.approvalList.children[0].copyKey,'invitationDecision.emptyList');
  assert.deepEqual(errors,[]);
});
