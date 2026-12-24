import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { translateAppText } from '../modules/app-language.js';

async function verifyPendingArchiveScope(app,assert){
  const declaration='let sbuildRenderedQuestionsProject=null;';
  const handler='async function sbuildRenderQuestions(){';
  const head=app.indexOf(handler);
  const tracked=app.lastIndexOf(declaration,head);
  const end=app.indexOf('$("sbuildQuestionProject").onchange=',head);
  assert.ok(head>=0&&end>head);
  const body=app.slice(tracked>=0?tracked:head,end);
  const node=()=>({children:[],append(...n){this.children.push(...n);},
    replaceChildren(...n){this.children=n;}});
  const document={createElement:node,createDocumentFragment:node};
  let resolveB;
  const pendingB=new Promise(resolve=>{resolveB=resolve;});
  const db={from(){return {select(){return this;},in(_column,ids){return {order(){
    return ids[0]==='b' ? pendingB : Promise.resolve({data:[{question_id:'a',author_contact_id:'designer'}]});
  }};}};}};
  const root=node();
  const harness=new Function('$','sb','document','disposeTechnicalDecisions','i18n',`
    let sbuildSelectedProject='A',sbuildQuestionRevision=0,sbuildDecisionPanels=[];
    const sbuildPendingDecisions=new Map(),user={},profile={};
    const projects=[{id:'A',name:'Project A'},{id:'B',name:'Project B'}];
    const sbuildQuestions=[{id:'a',project_id:'A',status:'answered',description:'A designer reply'},
      {id:'b',project_id:'B',status:'answered',description:'B designer reply'}];
    const mountTechnicalDecisions=()=>({});
    const sbuildQuestionMessage=async()=>document.createElement('p');
    ${body}
    return {show(project){sbuildSelectedProject=project;return sbuildRenderQuestions();}};
  `)(()=>root,db,document,()=>{}, {setText(node,key,params){node.textContent=translateAppText('uk',key,params);}});
  const contains=(n,content)=>n.textContent===content||n.children.some(child=>contains(child,content));
  await harness.show('A');
  assert.equal(contains(root,'A designer reply'),true);
  const openingB=harness.show('B');
  try{
    assert.equal(contains(root,'A designer reply'),false);
    assert.equal(contains(root,'B designer reply'),false);
  }finally{
    resolveB({data:[{question_id:'b',author_contact_id:'designer'}]});
    await openingB;
  }
  assert.equal(contains(root,'A designer reply'),false);
  assert.equal(contains(root,'B designer reply'),true);
}

test('opening another project hides the old designer archive before the new reply list resolves',async()=>{
  await verifyPendingArchiveScope(readFileSync(new URL('../app.html',import.meta.url),'utf8'),assert);
});
