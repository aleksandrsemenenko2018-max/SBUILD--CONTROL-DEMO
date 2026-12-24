const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('guidance copy translates without changing approved content, unsaved text or owner access',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const file=name=>readFile(join(root,'modules',name),'utf8');
 const language=encode(await file('app-language.js'));
 const quality=encode(await file('quality-templates.js'));
 const catalog=encode((await file('work-catalog.js')).replace('./quality-templates.js',quality));
 const safety=encode(await file('upload-safety.js'));
 const guidance=encode((await file('project-knowledge-guidance.js')).replace('./app-language.js',language)
  .replace('./work-catalog.js',catalog).replace('./upload-safety.js',safety));
 const markup=app.match(/knowledgeGuidancePanel[.]innerHTML='([^']+)';/)[1];
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#projectKnowledgeGuidance')).join('\n');
  await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+
   '<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>'+
   '<details id="projectKnowledgeGuidance">'+markup+'</details></body></html>');
  await page.evaluate(async ({language,guidance})=>{
   const {mountAppLanguage}=await import(language);mountAppLanguage({storage:null});
   const {mountProjectKnowledgeGuidance}=await import(guidance);
   const panel=document.querySelector('#projectKnowledgeGuidance');
   window.calls=[];window.ownerRole=true;
   const db={async rpc(name,params,options){
    window.calls.push({name,params,options});
    if(name!=='sbuild_project_guidance')throw Error('Unexpected write');
    return {error:null,data:[{guidance_id:'qa-guide',specialty_slug:'plaster',version:2,
     title:'Оригінал QA',guidance:'Затверджений текст QA',conditions:'Проєктні умови QA',source_url:'https://example.test/manual'}]};
   }};
   window.guidanceView=mountProjectKnowledgeGuidance(db,panel,()=>({actor:'a',project:'p',owner:window.ownerRole}));
   window.guidanceView.sync();
   panel.open=true;
  },{language,guidance});
  const panel=page.locator('#projectKnowledgeGuidance');
  await panel.getByRole('button',{name:'Редагувати настанову'}).click();
  await panel.getByLabel('Технологічна настанова').fill('Незбережена нотатка QA');
  await panel.getByRole('searchbox',{name:'Пошук настанов'}).fill('Проєктні умови QA');
  await page.locator('[data-app-language]').selectOption('en');
  assert.equal(await panel.getByRole('searchbox',{name:'Search guidance'}).inputValue(),'Проєктні умови QA');
  assert.equal(await panel.getByLabel('Technical guidance').inputValue(),'Незбережена нотатка QA');
  assert.equal(await panel.getByLabel('Specialty').inputValue(),'plaster');
  assert.equal(await panel.getByLabel('Specialty').locator('option:checked').textContent(),'Plastering');
  const search=panel.getByRole('searchbox',{name:'Search guidance'});
  await search.fill('Plastering');
  assert.equal(await panel.getByRole('heading',{name:'Оригінал QA'}).count(),1);
  assert.match(await panel.locator('li').innerText(),/Plastering.*Revision 2/s);
  assert.equal(await panel.getByLabel('Technical guidance').inputValue(),'Незбережена нотатка QA');
  assert.equal(await panel.getByRole('link',{name:'Source'}).getAttribute('href'),'https://example.test/manual');
  assert.equal(await panel.getByRole('link',{name:'Source'}).getAttribute('rel'),'noopener noreferrer');
  assert.match(await panel.locator('li').innerText(),/Оригінал QA.*Revision 2.*Затверджений текст QA.*Проєктні умови QA/s);
  await page.locator('[data-app-language]').selectOption('ru');
  assert.equal(await panel.getByLabel('Технологическая рекомендация').inputValue(),'Незбережена нотатка QA');
  assert.equal(await panel.getByRole('heading',{name:'Оригінал QA'}).count(),1);
  await panel.getByRole('searchbox',{name:'Поиск рекомендаций'}).fill('штукатурные');
  assert.equal(await panel.getByRole('heading',{name:'Оригінал QA'}).count(),1);
  assert.deepEqual(await page.evaluate(()=>window.calls),[{name:'sbuild_project_guidance',params:{p_project_id:'p'},options:{get:true}}]);
  await page.evaluate(()=>{window.ownerRole=false;window.guidanceView.sync();document.querySelector('#projectKnowledgeGuidance').open=true;});
  await panel.getByRole('link',{name:'Источник'}).waitFor();
  assert.equal(await panel.getByRole('button',{name:'Редактировать рекомендацию'}).count(),0);
  assert.equal(await panel.getByRole('button',{name:'Сохранить редакцию'}).count(),0);
 }finally{await browser.close();}
});
