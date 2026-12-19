import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
async function scenario(app, equal) {
 const start=app.indexOf('const el=id=>document.getElementById(id),status=el("opsStatus")');
 const source=app.slice(start,app.indexOf('el("opsOpenAttendance").onclick',start));
 const map=new Map(), button={};
 const form={resets:0,reset(){this.resets++;},querySelector:()=>button};
 map.set('opsIssueForm',form);
 const node=()=>({open:true,value:'',options:[],children:[],addEventListener(){},append(x){this.children.push(x);},
  replaceChildren(){this.options=[];this.children=[];this.value='';},
  add(o){this.options.push(o);this.value ||= o.value;}});
 const document={getElementById(id){if(!map.has(id))map.set(id,node());return map.get(id);},
  createElement:node,addEventListener(){}};
 const i18n={setText(n,key){n.textContent=key;},setPlainText(n,value){n.textContent=value;}};
 let writes=0, failRead=false, failWrite=false, holdWrite=false, finish;
 const draft={title:'QA',description:'Original',category:'problem',priority:'normal'};
 const sb={from(table){
  const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,
   then(done){return done(failRead&&table==='sbuild_issues'?{error:Error('offline')}:{data:[]});},
   async insert(){writes++;if(holdWrite)return new Promise(resolve=>{finish=resolve;});return failWrite?{error:Error('not saved')}:{error:null};}};
  return q;
 }};
 const mount=new Function('document','i18n','sb','Option','FormData',
  'const user={id:"worker"}, profile={role:"worker",active:true}, projects=[{id:"p",name:"P"}];let resetOperationsView;\n'+source+'\nreturn {load};');
 const {load}=mount(document,i18n,sb,function(name,value){this.value=value;},class {constructor(){this.d={...draft};}get(field){return this.d[field];}});
 await load();
 failRead=true;
 await form.onsubmit({preventDefault(){},currentTarget:form});
 equal(writes,1);
 equal(form.resets,1);
 equal(map.get('opsStatus').textContent,'operations.createdListUnavailable');
 failRead=false;
 await load();
 equal(writes,1);
 failWrite=true;
 await form.onsubmit({preventDefault(){},currentTarget:form});
 equal(form.resets,1);
 equal(map.get('opsStatus').textContent,'not saved');
 failWrite=false;holdWrite=true;
 const pending=form.onsubmit({preventDefault(){},currentTarget:form});
 draft.description='New unsent description';
 finish({error:null});await pending;
 equal(form.resets,1);
 equal(draft.description,'New unsent description');
 equal(writes,3);
 equal(map.get('opsStatus').textContent,'operations.created');
}
test('confirmed issue creation survives a failed list refresh',()=>scenario(app,assert.equal));
