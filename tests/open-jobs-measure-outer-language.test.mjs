import assert from 'node:assert/strict';import test from 'node:test';import {readFile} from 'node:fs/promises';import {mountAppLanguage} from '../modules/app-language.js';
test('open job and reported measurement headings translate without changing stored units',async()=>{
 const app=await readFile(new URL('../app.html',import.meta.url),'utf8');const js=app.indexOf('<details id="openJobsSettings"'),je=app.indexOf('<details data-open-jobs hidden>',js),ms=app.indexOf('<div class="measure-heading">'),me=app.indexOf('<div class="report-measures"',ms);assert.ok(js>=0&&je>js&&ms>=0&&me>ms);
 const scope=app.slice(js,je)+app.slice(ms,me);const labels=['Публікація робіт і відгуки','Об’єкт відкритих завдань','Позиції виконаних робіт','Усі позиції належать до вибраної зони'];
 const nodes=labels.map(t=>{const i=scope.indexOf(t),j=scope.lastIndexOf('<',i);assert.ok(i>=0&&j>=0);const marker=/data-i18n="([^"]+)"/.exec(scope.slice(j,i));return{textContent:t,childElementCount:0,getAttribute:()=>marker?.[1]}});
 const doc={documentElement:{},querySelectorAll:s=>s==='[data-i18n]'?nodes.filter(x=>x.getAttribute()):[],addEventListener(){},removeEventListener(){}};const c=mountAppLanguage({document:doc,storage:null});
 c.setLanguage('en');assert.deepEqual(nodes.map(x=>x.textContent),['Job posting and responses','Project for open jobs','Completed work items','All items belong to the selected zone']);
 c.setLanguage('ru');assert.deepEqual(nodes.map(x=>x.textContent),['Публикация работ и отклики','Объект открытых заданий','Позиции выполненных работ','Все позиции относятся к выбранной зоне']);
 const units=/<select name="unit">([\s\S]*?)<\/select>/.exec(app.slice(app.indexOf('<div class="report-measures" id="reportMeasures">')));assert.ok(units);assert.equal(units[1],'<option>м²</option><option>м.п.</option><option>м³</option><option>шт</option><option>комплект</option><option>полюс</option>');assert.ok(scope.includes('<select id="openJobsProject">'));
});
