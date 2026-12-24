import assert from 'node:assert/strict';import test from 'node:test';import {readFile} from 'node:fs/promises';import {mountAppLanguage} from '../modules/app-language.js';
test('static invite role labels and personal Telegram heading translate without changing role identities',async()=>{
 const app=await readFile(new URL('../app.html',import.meta.url),'utf8');const part=app.slice(app.indexOf('<form id="inviteForm">'),app.indexOf('<div id="inviteResult">'));
 const roleOptions=[...part.matchAll(/<option value="([^"]+)"(?: data-i18n="([^"]+)")?>([^<]+)<\/option>/g)].map(([,value,key,textContent])=>({value,textContent,attrs:key?{'data-i18n':key}:{},getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v},childElementCount:0}));
 const summary=/<summary(?: data-i18n="([^"]+)")?>Особисті сповіщення Telegram<\/summary>/.exec(app);assert.ok(summary);
 const telegram={textContent:'Особисті сповіщення Telegram',attrs:summary[1]?{'data-i18n':summary[1]}:{},getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v},childElementCount:0};
 const nodes=[telegram,...roleOptions],doc={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?nodes.filter(n=>n.attrs['data-i18n']):[]},addEventListener(){},removeEventListener(){}};
 const i18n=mountAppLanguage({document:doc,storage:null}),select={value:'foreman'};
 const values=['worker','brigadier','foreman','accountant','technical_director','commercial_director'];
 i18n.setLanguage('en');assert.deepEqual(nodes.map(n=>n.textContent),['Personal Telegram notifications','Worker','Crew lead','Foreman','Accountant','Technical director','Commercial director']);assert.deepEqual(roleOptions.map(n=>n.value),values);assert.equal(select.value,'foreman');
 i18n.setLanguage('ru');assert.deepEqual(nodes.map(n=>n.textContent),['Личные уведомления Telegram','Рабочий','Бригадир','Прораб','Бухгалтер','Технический директор','Коммерческий директор']);assert.deepEqual(roleOptions.map(n=>n.value),values);assert.equal(select.value,'foreman');
});
