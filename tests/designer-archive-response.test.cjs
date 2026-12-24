const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');

test('designer archive transport rejection shows a retry rather than stale content',async()=>{
  const {translateAppText}=await import('../modules/app-language.js');
  const i18n={setText(node,key,params){node.textContent=translateAppText('uk',key,params);}};
  const app=fs.readFileSync(path.join(__dirname,'../app.html'),'utf8');
  const start=app.indexOf('let sbuildRenderedQuestionsProject=null;');
  const end=app.indexOf('\n  const messages=new Map();',start);
  assert.ok(start>=0&&end>start);
  const root={children:[{textContent:'Old answer'}],replaceChildren(...nodes){this.children=nodes;}};
  const document={createElement:()=>({setAttribute(){}})};
  const query={select:()=>query,in:()=>query,order:async()=>{throw Error('synthetic connection closed');}};
  const run=Function('$','document','sb','disposeTechnicalDecisions','i18n',`
    const sbuildQuestions=[{project_id:'fixture',id:'test-question'}];
    let sbuildSelectedProject='fixture',sbuildQuestionRevision=0;
    ${app.slice(start,end)}
    }
    sbuildRenderedQuestionsProject='fixture';
    return sbuildRenderQuestions;
  `)(()=>root,document,{from:()=>query},()=>{},i18n);
  await run();
  assert.deepEqual(root.children.map(node=>node.textContent),[
    'Не вдалося завантажити відповіді.','Повторити завантаження відповідей',
  ]);
  assert.equal(typeof root.children[1].onclick,'function');
});
