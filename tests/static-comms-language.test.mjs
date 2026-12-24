import assert from 'node:assert/strict';import test from 'node:test';import {readFile} from 'node:fs/promises';import {mountAppLanguage} from '../modules/app-language.js';
test('contact and question options and empty project picker localize without changing values',async()=>{
 const app=await readFile(new URL('../app.html',import.meta.url),'utf8'),all=[];
 const make=(value='',textContent='',key)=>{const o={value,textContent,children:[],style:{},attrs:key?{'data-i18n':key}:{},getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v},append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},get childElementCount(){return this.children.length}};all.push(o);return o};
 const begin=app.indexOf('<form id="sbuildContactForm"'),end=app.indexOf('<div id="sbuildQuestionList">',begin);assert.ok(begin>=0&&end>begin);
 const options=[...app.slice(begin,end).matchAll(/<option value="([^"]+)"(?: data-i18n="([^"]+)")?>([^<]+)<\/option>/g)].map(([,v,k,t])=>make(v,t,k));
 const nodes={};for(const key of ['sbuildContactProject','sbuildQuestionProject']){nodes[key]=make();nodes[key].parentElement=make();nodes[key+'Buttons']=make()}
 const doc={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?all.filter(n=>n.attrs['data-i18n']):[]},createElement:()=>make(),getElementById:k=>nodes[k],addEventListener(){},removeEventListener(){}};
 const i18n=mountAppLanguage({document:doc,storage:null});i18n.setLanguage('en');
 const start=app.indexOf('function sbuildProjectPicker(){'),stop=app.indexOf('\nconst sbuildOriginalLoadProjects',start);assert.ok(start>=0&&stop>start);
 Function('$','document','projects','i18n',app.slice(start,stop)+'\nsbuildProjectPicker();')(k=>nodes[k],doc,[],i18n);
 const msg=nodes.sbuildContactProjectButtons.children[0],values=['designer','foreman','director','customer','architect','other','question','approval','problem','task'];
 assert.deepEqual(options.map(x=>x.value),values);assert.deepEqual(options.map(x=>x.textContent),['Designer','Foreman','Director','Client','Architect','Other specialist','Question','Approval','Issue / unfinished work','Task']);assert.equal(msg.textContent,'There are no projects yet. Create a project in My projects.');i18n.setLanguage('ru');assert.deepEqual(options.map(x=>x.value),values);assert.deepEqual(options.map(x=>x.textContent),['Дизайнер','Прораб','Директор','Заказчик','Архитектор','Другой специалист','Вопрос','Согласование','Проблема / недоделка','Задание']);assert.equal(msg.textContent,'Объектов пока нет. Создайте объект в разделе «Мои объекты».');
});
