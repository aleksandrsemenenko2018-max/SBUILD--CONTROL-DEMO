import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';

const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const start=app.indexOf('async function sbuildQuestionMessage(');
const end=app.indexOf('$("sbuildQuestionProject").onchange=',start);
assert.ok(start>=0&&end>start);

test('question archive retry and attachment feedback repaint without editing replies, scope or signed paths',async()=>{
  function node(tag){
    const attrs=new Map();
    return {tag,children:[],textContent:'',
      get childElementCount(){return this.children.length;},
      setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k)??null,
      removeAttribute:k=>attrs.delete(k),
      append(...children){this.children.push(...children);},
      replaceChildren(...children){this.children=children;}};
  }
  const root=node('root');
  const all=n=>[n,...n.children.flatMap(all)];
  const document={documentElement:{},addEventListener(){},createElement:node,createDocumentFragment:()=>node('fragment'),
    querySelectorAll:s=>s.startsWith('[data-')?all(root).filter(n=>n.getAttribute(s.slice(1,-1))!==null):[]};
  const i18n=mountAppLanguage({document,storage:null});
  const path='synthetic/attachment.pdf',missing='synthetic/missing.pdf',signed='https://files.example.invalid/safe/attachment.pdf';
  const project='qa-project',question='qa-sent',draft='qa-draft',answered='qa-answered';
  const reads=[],attachments=[];
  const replies=[
    {question_id:question,body:'Фото QA',media_path:missing},
    {question_id:answered,author_contact_id:'designer',body:'Текст відповіді QA',media_path:path}
  ];
  let failed=true;
  const sb={
    from(table){assert.equal(table,'sbuild_question_messages');return {select(){return this;},in(key,ids){reads.push([key,ids]);return this;},async order(){return failed?{error:Error('offline')}:{data:replies};}}},
    storage:{from(bucket){assert.equal(bucket,'sbuild-question-media');return {async createSignedUrl(value,seconds){attachments.push([value,seconds]);return value===path?{data:{signedUrl:signed}}:{error:Error('missing')};}}}}
  };
  const questions=[
    {id:question,project_id:project,status:'sent',description:'Питання QA',recipient_contact_id:'designer'},
    {id:draft,project_id:project,status:'draft',description:'Чернетка QA',recipient_contact_id:'designer'},
    {id:answered,project_id:project,status:'answered',description:'Закрите питання QA'},
    {id:'other',project_id:'other-project',status:'answered',description:'Чужий проєкт QA'}
  ];
  const render=new Function('deps',`
    const {document,i18n,sb,root,project,questions,signed}=deps;
    const $=id=>root,projects=[{id:project,name:'Об’єкт QA'}],sbuildContacts=[{id:'designer',name:'Дизайнер QA'}];
    let sbuildSelectedProject=project,sbuildQuestionRevision=0,sbuildDecisionPanels=[],sbuildQuestions=questions;
    const user={},profile={role:'worker',active:true},sbuildPendingDecisions=new Map();
    const disposeTechnicalDecisions=()=>{},mountTechnicalDecisions=()=>({});
    const sbuildRenderTelegramSend=()=>{throw Error('Unexpected send');};
    const isStorageObjectPath=path=>typeof path==='string';
    const signedStorageUrl=url=>url===signed?url:null,sbuildStorageOrigin='https://files.example.invalid';
    `+app.slice(start,end)+`return sbuildRenderQuestions;`
  )({document,i18n,sb,root,project,questions,signed});
  const texts=()=>all(root).map(n=>n.textContent);
  i18n.setLanguage('en');await render();
  assert.ok(texts().includes('Could not load replies.'));
  assert.ok(texts().includes('Retry loading replies'));
  i18n.setLanguage('ru');
  assert.ok(texts().includes('Не удалось загрузить ответы.'));
  assert.equal(reads.length,1);
  failed=false;
  const retry=all(root).find(n=>n.tag==='button');
  await retry.onclick();
  assert.ok(texts().includes('Обращения в работе · 2'));
  assert.ok(texts().includes('✓ Ответы на вопросы · 1'));
  assert.ok(texts().includes('Ожидает ответа'));
  assert.ok(texts().includes('Черновик'));
  assert.ok(texts().includes('Детали и вложения'));
  assert.ok(texts().includes(' · Вложение недоступно'));
  assert.ok(texts().includes(' 📎 Открыть файл'));
  assert.ok(texts().includes('Telegram · Текст відповіді QA'));
  assert.ok(texts().includes('Об’єкт QA · Дизайнер QA'));
  assert.ok(!texts().includes('Чужий проєкт QA'));
  i18n.setLanguage('uk');
  assert.ok(texts().includes('Звернення в роботі · 2'));
  assert.ok(texts().includes('✓ Відповіді на питання · 1'));
  i18n.setLanguage('en');
  assert.ok(texts().includes('Open requests · 2'));
  assert.ok(texts().includes('✓ Question replies · 1'));
  assert.ok(texts().includes(' · Attachment unavailable'));
  assert.ok(texts().includes(' 📎 Open file'));
  assert.ok(texts().includes('Telegram · Текст відповіді QA'));
  assert.deepEqual(all(root).filter(n=>n.tag==='a').map(n=>[n.href,n.rel]),[[signed,'noopener noreferrer']]);
  assert.deepEqual(reads,[['question_id',[question,draft,answered]],['question_id',[question,draft,answered]]]);
  assert.deepEqual(attachments,[[missing,600],[path,600]]);
  questions.splice(0,2);
  await render();
  assert.ok(texts().includes('No open requests'));
  i18n.setLanguage('ru');
  assert.ok(texts().includes('Нет открытых обращений'));
  assert.deepEqual(reads.at(-1),['question_id',[answered]]);
  assert.equal(reads.length,3);
  assert.deepEqual(attachments,[[missing,600],[path,600],[path,600]]);
});
