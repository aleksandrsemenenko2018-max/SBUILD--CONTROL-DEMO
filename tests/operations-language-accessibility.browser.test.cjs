const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('mobile issue form, choices and live feedback stay accessible across a language switch', async () => {
  const root=join(__dirname,'..');
  const app=await readFile(join(root,'app.html'),'utf8');
  const dictionary=await readFile(join(root,'modules/app-language.js'));
  const panel=app.match(/<details id="sbuildOperations">[\s\S]+?<\/details>/)?.[0];
  const runtime=app.match(/\(function\(\)\{\nconst el=id=>document\.getElementById\(id\),status=el\("opsStatus"\);[\s\S]+?\n\}\)\(\);/)?.[0];
  assert.ok(panel && runtime);
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage({viewport:{width:360,height:800}});
    const css=app.split('\n').filter(line=>line.startsWith('#ops')).join('\n');
    await page.setContent('<!doctype html><html lang="uk"><head><style>'+css+
      '</style></head><body><select data-app-language><option value="uk">Українська</option>'+
      '<option value="en">English</option><option value="ru">Русский</option></select>'+
      panel.replace('id="sbuildOperations"','id="sbuildOperations" open')+'</body></html>');
    await page.evaluate(async ({languageUrl,runtime})=>{
      const {mountAppLanguage}=await import(languageUrl);
      const i18n=mountAppLanguage({storage:null});
      const user={id:'synthetic-owner'},profile={role:'owner',active:true};
      const projects=[{id:'project-a',name:'Будівля QA'}];
      let resetOperationsView;
      const attendancePanel={open(){}};
      const rows=[];
      const result=data=>({data,error:null});
      const sb={from(table){
        return {
          select(){return this},
          eq(){return this},
          order(){return this},
          limit(){return Promise.resolve(result(rows.slice()))},
          then(resolve,reject){return Promise.resolve(result([])).then(resolve,reject)},
          insert(values){rows.push({...values,id:'case-1',status:'open'});return Promise.resolve(result(null))},
        };
      }};
      // Execute the repository operations component without loading any remote dependency.
      eval(runtime);
      document.dispatchEvent(new Event('sbuild:projects-loaded'));
    },{languageUrl:'data:text/javascript;base64,'+dictionary.toString('base64'),runtime});
    await page.getByText('Питань поки немає',{exact:true}).waitFor();
    await page.getByRole('textbox',{name:'Коротка назва проблеми'}).fill('Зона QA');
    await page.getByRole('textbox',{name:'Опис, що потрібно вирішити'}).fill('Опис QA');
    await page.getByRole('combobox',{name:'Пріоритет'}).selectOption('urgent');
    await page.locator('[data-app-language]').selectOption('en');
    assert.equal(await page.getByRole('textbox',{name:'Short issue title'}).inputValue(),'Зона QA');
    assert.equal(await page.getByRole('combobox',{name:'Priority'}).inputValue(),'urgent');
    await page.getByRole('button',{name:'Create issue'}).click();
    const status=page.getByRole('status');
    await page.getByText('Issue created',{exact:true}).waitFor();
    const list=page.locator('#opsIssues');
    assert.match(await list.innerText(),/Зона QA.*Urgent.*Open.*Опис QA/s);
    await list.getByRole('combobox',{name:'Assignee'}).focus();
    assert.equal(await list.getByRole('combobox',{name:'Assignee'}).evaluate(x=>x===document.activeElement),true);
    assert.equal(await list.evaluate(x=>x.scrollWidth===x.clientWidth),true);
    await page.locator('[data-app-language]').selectOption('ru');
    assert.equal(await status.innerText(),'Вопрос создан');
    assert.match(await list.innerText(),/Зона QA.*Срочный.*Открыто.*Опис QA/s);
  } finally {
    await browser.close();
  }
});
