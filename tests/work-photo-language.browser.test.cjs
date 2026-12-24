const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('the work-photo form changes language without replacing the selected stage, subject or note', async () => {
  const root=join(__dirname,'..');
  const app=await readFile(join(root,'app.html'),'utf8');
  const dictionary=await readFile(join(root,'modules/app-language.js'));
  const form=app.match(/<form id="photoUploadForm">[\s\S]+?<\/form>/)?.[0];
  assert.ok(form);
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage();
    const picker='<select data-app-language><option value="uk">Українська</option><option value="ru">Русский</option><option value="en">English</option></select>';
    await page.setContent('<!doctype html><html lang="uk"><head><meta charset="utf-8"></head><body>'+picker+form+'</body></html>');
    await page.evaluate(async languageUrl=>{
      const {mountAppLanguage}=await import(languageUrl);
      mountAppLanguage({storage:null});
    },'data:text/javascript;base64,'+dictionary.toString('base64'));
    const stage=page.locator('[name=stage]');
    const subject=page.locator('[name=subject]');
    const note=page.locator('[name=note]');
    await stage.selectOption('hidden_before_close');
    await subject.selectOption('waterproofing');
    await note.fill('Синтетична примітка, не перекладати');
    await page.locator('[data-app-language]').selectOption('en');
    assert.equal(await page.locator('html').getAttribute('lang'),'en');
    assert.equal(await stage.locator('option:checked').textContent(),'Concealed work before closure');
    assert.equal(await subject.locator('option:checked').textContent(),'Waterproofing');
    assert.equal(await note.getAttribute('placeholder'),'Photo note');
    assert.equal(await page.getByRole('textbox',{ name:'Photo note' }).count(),1);
    assert.equal(await page.getByRole('button',{name:'Add photo'}).count(),1);
    await page.locator('[data-app-language]').selectOption('ru');
    assert.equal(await page.getByRole('button',{name:'Добавить фото'}).count(),1);
    assert.equal(await stage.inputValue(),'hidden_before_close');
    assert.equal(await subject.inputValue(),'waterproofing');
    assert.equal(await note.inputValue(),'Синтетична примітка, не перекладати');
  } finally {
    await browser.close();
  }
});
