import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {clientPhotoCaption} from '../modules/client-report.js';

test('client photo selection follows language without refetching or changing selected evidence',async()=>{
 const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
 const start=app.indexOf('function addClientPhoto('),end=app.indexOf('\nasync function readClientCharges',start);
 assert.ok(start>=0&&end>start);
 const nodes=[];
 const document={documentElement:{},addEventListener(){},
  querySelectorAll:s=>s==='[data-i18n]'?nodes.filter(n=>n.getAttribute('data-i18n')):[],
  createElement(){
   const attrs=new Map();
   const node={children:[],style:{},setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k),
    removeAttribute:k=>attrs.delete(k),append(...x){this.children.push(...x);},
    insertBefore(x,b){this.children.splice(this.children.indexOf(b),0,x);}};
   nodes.push(node);return node;
  }};
 const i18n=mountAppLanguage({document,storage:null});
 const clientPhotos=document.createElement('div'),selectedPhotos=new Map(),calls=[];
 let complete,fail,renders=0;
 const clientPhotoImage=path=>{calls.push(path);return new Promise((resolve,reject)=>{complete=resolve;fail=reject;});};
 const add=new Function('document','i18n','clientPhotoCaption','clientPhotos','clientPhotoImage','URL','selectedPhotos','renderClientPreview',
  'let clientVersion=1,clientPhotoVersion=0;const clientPhotoUrls=new Set();\n'+app.slice(start,end)+'\nreturn addClientPhoto')(
  document,i18n,clientPhotoCaption,clientPhotos,clientPhotoImage,{createObjectURL:()=> 'blob:qa'},selectedPhotos,()=>{renders++;});
 add({stage:'before',storage_path:'qa/file'},{id:'work',description:'Моя робота'},'До початку',1);
 const row=clientPhotos.children[0],[preview,message,label]=row.children;
 i18n.setLanguage('en');assert.equal(preview.textContent,'Preview photo · Моя робота · Before work');
 const pending=preview.onclick();
 i18n.setLanguage('ru');assert.equal(message.textContent,'Загрузка…');
 fail(new Error());await pending;assert.equal(message.textContent,'Не удалось загрузить фото.');
 const retry=preview.onclick();complete({});await retry;
 const [include,,caption]=label.children;
 assert.equal(caption.textContent,'Добавить фото в отчёт · Моя робота · До начала');
 include.checked=true;include.onchange();
 const selected=selectedPhotos.get('work')[0];
 i18n.setLanguage('uk');
 assert.equal(caption.textContent,'Додати фото до звіту · Моя робота · До початку');
 assert.equal(include.checked,true);assert.equal(selectedPhotos.get('work')[0],selected);
 assert.deepEqual(selected,{src:'blob:qa',caption:'До початку',stage:'before'});
 assert.equal(message.textContent,'');assert.equal(renders,1);
 assert.deepEqual(calls,['qa/file','qa/file']);
});
