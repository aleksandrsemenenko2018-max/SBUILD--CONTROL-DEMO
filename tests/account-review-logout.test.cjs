const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');

test('explicit logout removes the pending approval list and ignores its late read',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../app.html'),'utf8');
 const logout=source.slice(source.indexOf('$("logout").onclick='),source.indexOf('const sectionTabs='));
 const list=source.slice(source.indexOf('let approvalListRequest=0;'),source.indexOf('// v26: project contacts'));
 const create=()=>({children:[],append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;}});
 const nodes={logout:{},email:{},password:{},approvalList:create(),loadApprovals:{}};
 nodes.approvalList.children=[{textContent:'Synthetic pending worker'}];
 let releaseRead,releaseLogout;
 const read=new Promise(done=>{releaseRead=done;});
 const leaving=new Promise(done=>{releaseLogout=done;});
 const sb={functions:{invoke:()=>read},auth:{signOut:()=>leaving}};
 Function('$','sb','refresh','document','i18n',
  'let authEpoch=0;\n'+list+'\n'+logout)(id=>nodes[id],sb,async()=>{}, {createElement:create},{});
 const pending=nodes.loadApprovals.onclick();
 const logoutDone=nodes.logout.onclick();
 try {
  assert.deepEqual(nodes.approvalList.children,[]);
  releaseRead({data:{requests:[{requested_name:'Synthetic pending worker',requested_role:'worker'}]}});
  await pending;
  assert.deepEqual(nodes.approvalList.children,[]);
 } finally{releaseLogout();await logoutDone;}
});
