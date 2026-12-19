const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('the mobile zone editor localizes labels and status while preserving hierarchy values and names', async () => {
  const root=join(__dirname,'..');
  const app=await readFile(join(root,'app.html'),'utf8');
  const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
  const lang=encode(await readFile(join(root,'modules/app-language.js'),'utf8'));
  const zone=encode((await readFile(join(root,'modules/zone-hierarchy.js'),'utf8')).replace('./app-language.js',lang));
  const panel=app.match(/<details id="sbuildZoneHierarchy"[^>]*>[\s\S]+?<\/details>/)?.[0];
  assert.ok(panel);
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage({viewport:{width:360,height:800}});
    const styles=app.split('\n').filter(line=>line.startsWith('#zoneHierarchy')).join('\n');
    await page.setContent('<!doctype html><html><head><style>.hidden{display:none!important}'+styles+
       '</style></head><body><select data-app-language><option value="uk">Українська</option>'+
       '<option value="ru">Русский</option><option value="en">English</option></select>'+panel+'</body></html>');
    await page.evaluate(async ({lang,zone})=>{
      const {mountAppLanguage}=await import(lang); mountAppLanguage({storage:null});
      const {mountZoneHierarchy}=await import(zone);
      const rows=[{id:'floor-1',name:'Поверх QA',kind:'floor',parent_id:null}];
      const success=data=>({data,error:null});
      window.syntheticWrites=[];
      const sb={from(){return {
        select(){return this},eq(){return this},order(){return Promise.resolve(success(rows.slice()))},
        insert(input){
          window.syntheticWrites.push(input);
          rows.push({...input,id:'room-1'});
          return {select(){return Promise.resolve(success([{id:'room-1'}]))}};
        }
      }}};
      const panel=document.querySelector('#sbuildZoneHierarchy');
      mountZoneHierarchy({sb,panel,getState:()=>({user:{id:'owner'},profile:{active:true,role:'owner'},projects:[{id:'p',name:'Об’єкт QA'}]})});
      panel.open=true;
    },{lang,zone});
    const editor=page.locator('#zoneHierarchyForm');
    const locale=page.locator('[data-app-language]');
    await editor.getByRole('combobox',{name:'Рівень'}).selectOption('room');
    await editor.getByRole('combobox',{name:'Батьківська зона'}).selectOption('floor-1');
    await editor.getByRole('textbox',{name:'Назва'}).fill('Кімната QA');
    await locale.selectOption('en');
    assert.equal(await editor.getByRole('combobox',{name:'Level'}).inputValue(),'room');
    assert.equal(await editor.getByRole('combobox',{name:'Parent zone'}).inputValue(),'floor-1');
    assert.equal(await editor.getByRole('textbox',{name:'Name'}).inputValue(),'Кімната QA');
    assert.equal(await editor.evaluate(x=>x.scrollWidth===x.clientWidth),true);
    await editor.getByRole('button',{name:'Add zone'}).click();
    await page.getByText('Zone saved.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Rename Кімната QA'}).count(),1);
    await locale.selectOption('ru');
    assert.equal(await page.locator('#zoneHierarchyStatus').innerText(),'Зона сохранена.');
    assert.equal(await page.getByRole('button',{name:'Переименовать Кімната QA'}).count(),1);
    assert.deepEqual(await page.evaluate(()=>window.syntheticWrites),[
      {name:'Кімната QA',project_id:'p',kind:'room',parent_id:'floor-1'}
    ]);
  } finally { await browser.close(); }
});
