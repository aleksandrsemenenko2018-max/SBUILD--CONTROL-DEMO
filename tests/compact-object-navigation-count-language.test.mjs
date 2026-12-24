import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';

const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const start=app.indexOf('function sbuildRenderProjectNav(){'),end=app.indexOf('let sbuildSeenReplies=',start);
assert.ok(start>=0&&end>start);

test('compact object navigation translates the active count without changing project names or selection',async()=>{
  const all=node=>[node,...node.children.flatMap(all)];
  function element(tag,id=''){
    const attrs=new Map();
    const n={tag,id,children:[],value:'',textContent:'',hidden:false,open:false,
      get childElementCount(){return this.children.length;},
      getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),
      append(...nodes){for(const child of nodes){child.remove();child.parentElement=this;this.children.push(child);}},
      remove(){if(this.parentElement){const p=this.parentElement;p.children=p.children.filter(c=>c!==this);this.parentElement=null;}},
      insertBefore(child,before){child.remove();const index=before?this.children.indexOf(before):-1;child.parentElement=this;if(index>=0)this.children.splice(index,0,child);else this.children.push(child);},
      replaceChildren(...nodes){for(const child of this.children)child.parentElement=null;this.children=[];this.append(...nodes);},
      querySelectorAll(selector){return all(this).slice(1).filter(c=>c.tag===selector);},
      querySelector(selector){return this.querySelectorAll(selector)[0]??null;},
      closest(){return null;},addEventListener(){}};
    return n;
  }
  const host=element('div','sbuildComms'),nav=element('div','sbuildObjectNav'),
    panel=element('div','sbuildObjectPanel'),details=element('details'),
    contactProject=element('select','sbuildContactProject'),questionProject=element('select','sbuildQuestionProject');
  panel.append(details,contactProject,questionProject);host.append(nav,panel);
  const $=id=>all(host).find(n=>n.id===id);
  const document={documentElement:{},createElement:element,addEventListener(){},
    querySelectorAll:s=>s.startsWith('[data-')?all(host).filter(n=>n.getAttribute(s.slice(1,-1))!==null):[]};
  const i18n=mountAppLanguage({document,storage:null});
  const projects=[{id:'a',name:'Проєкт {count} QA'},{id:'b',name:'Об’єкт Б'}];
  const requests=[{project_id:'a',status:'draft'},{project_id:'a',status:'sent'},{project_id:'a',status:'answered'}];
  const actions=[];
  const mount=new Function('deps',`
    const {$,document,i18n,projects,requests,actions}=deps;
    let sbuildSelectedProject=null;
    const sbuildQuestions=requests,sbuildUpdateRecipients=()=>actions.push(['recipients',sbuildSelectedProject]),
      sbuildRenderContacts=()=>actions.push(['contacts',sbuildSelectedProject]),
      sbuildRenderQuestions=async()=>{actions.push(['questions',sbuildSelectedProject]);};
    `+app.slice(start,end)+`
    sbuildRenderProjectNav();
    return ()=>sbuildSelectedProject;
  `);
  i18n.setLanguage('en');
  const selected=mount({$,document,i18n,projects,requests,actions});
  const tile=index=>$('sbuildObjectNav').children[index];
  assert.equal(tile(0).textContent,'▸ Проєкт {count} QA · 2 active');
  assert.equal(tile(1).textContent,'▸ Об’єкт Б');
  await tile(0).onclick();
  assert.equal(selected(),'a');assert.equal(contactProject.value,'a');assert.equal(questionProject.value,'a');
  assert.equal(tile(0).textContent,'▾ Проєкт {count} QA · 2 active');
  assert.equal($('sbuildObjectPanel').hidden,false);
  details.open=true;
  i18n.setLanguage('ru');
  assert.equal(tile(0).textContent,'▾ Проєкт {count} QA · 2 активных');
  i18n.setLanguage('uk');
  assert.equal(tile(0).textContent,'▾ Проєкт {count} QA · 2 активних');
  assert.equal(details.open,true);
  assert.equal(selected(),'a');assert.equal(contactProject.value,'a');assert.equal(questionProject.value,'a');
  assert.deepEqual(actions,[['recipients','a'],['contacts','a'],['questions','a']]);
  await tile(1).onclick();
  assert.equal(selected(),'b');assert.equal(tile(1).textContent,'▾ Об’єкт Б');
  assert.equal(contactProject.value,'b');assert.equal(questionProject.value,'b');
  assert.deepEqual(actions,[['recipients','a'],['contacts','a'],['questions','a'],
    ['recipients','b'],['contacts','b'],['questions','b']]);
});
