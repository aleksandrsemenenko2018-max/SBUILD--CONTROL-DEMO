import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {mountAppLanguage} from '../modules/app-language.js';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
test('object and private photo templates localize labels and alt text without changing control state',()=>{
 const p=app.indexOf('<section id="projects"'),q=app.indexOf('<label><span data-i18n="projectList.search">',p);
 const a=app.indexOf('<section id="photoSubjectRules"'),b=app.indexOf('<section id="workPhotoRecheckManager"',a);
 assert.ok(p>=0&&q>p&&a>=0&&b>a);
 const markup=app.slice(p,q)+app.slice(a,b);
 const upload=app.match(/<form id="photoUploadForm">[\s\S]+?<\/form>/)?.[0];
 assert.ok(upload);
 const nodes=[];
 for(const tag of (markup+upload).matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)){
   const attributes=Object.fromEntries([...tag[2].matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
   if(!Object.keys(attributes).some(k=>k.startsWith('data-i18n'))&&!['input','select','button','img','option'].includes(tag[1]))continue;
   nodes.push({tag:tag[1],attrs:attributes,textContent:'',childElementCount:0,
    getAttribute(k){return this.attrs[k]??null;},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}});
 }
 const find=(key,marker='data-i18n')=>{const n=nodes.find(n=>n.attrs[marker]===key);assert.ok(n,key);return n;};
 const file={synthetic:true};
 const input=nodes.find(n=>n.tag==='input'&&n.attrs.name==='photo');
 assert.equal(input.attrs.type,'file');input.files=[file];
 const subject=nodes.find(n=>n.tag==='input'&&n.attrs.value==='waterproofing');subject.checked=true;
 const customer=nodes.find(n=>n.tag==='select'&&n.attrs.name==='customer');customer.value='synthetic-customer';
 const confirm=nodes.find(n=>n.tag==='input'&&n.attrs.name==='confirm');confirm.checked=true;
 const unit=nodes.find(n=>n.tag==='select'&&n.attrs.name==='unit');unit.value='cm';
 const opts=nodes.filter(n=>n.tag==='option'&&['mm','cm','m'].includes(n.attrs.value));
 assert.deepEqual(opts.map(n=>n.attrs.value),['mm','cm','m']);
 const doc={documentElement:{},addEventListener(){},removeEventListener(){},querySelectorAll(selector){
   const marker=selector.match(/^\[([^\]]+)\]$/)?.[1];return marker?nodes.filter(n=>Object.hasOwn(n.attrs,marker)):[];}};
 const language=mountAppLanguage({document:doc,storage:null});
 language.setLanguage('en');
 for(const [key,text] of [
  ['app.tagline','Construction management'],['projectCreateForm.title','New project'],['projectList.editName','Project name'],
  ['photoPanel.subjectRules','Types of required photos before closure'],['workPhotos.wiring','Electrical wiring'],
  ['photoPanel.saveSubjects','Save required photo types'],['photoPanel.reportPhotos','Report photos'],['photoPanel.hiddenReminders','Concealed-work reminders'],
  ['photoPanel.closePhoto','Close photo'],['photoPanel.copyAccess','Customer access to a copy of concealed work'],
  ['photoPanel.confirmCopy','I approve this copy for the selected customer'],['photoPanel.grantCopy','Grant access to the copy'],
  ['photoPanel.revokeCopy','Revoke access'],['photoPanel.measurements','Measurements on this photo'],['photoPanel.measuredItem','What was measured'],
  ['photoPanel.measurementValue','Value'],['photoPanel.recordMeasurement','Record measurement']])assert.equal(find(key).textContent,text);
 const img=find('photoPanel.privatePhoto','data-i18n-alt'),copy=find('photoPanel.copyPreview','data-i18n-alt');
 assert.equal(img.attrs.alt,'Private work photo');assert.equal(copy.attrs.alt,'Copy of concealed work for approval');
 const name=find('projectCreateForm.namePlaceholder','data-i18n-placeholder');
 assert.equal(name.attrs.placeholder,'For example, Dental clinic');
 assert.deepEqual(opts.map(n=>n.textContent),['mm','cm','m']);
 language.setLanguage('ru');
 assert.equal(img.attrs.alt,'Приватное фото работы');assert.equal(copy.attrs.alt,'Копия скрытой работы для согласования');
 assert.equal(find('photoPanel.confirmCopy').textContent,'Подтверждаю эту копию для выбранного заказчика');
 assert.equal(find('projectCreateForm.title').textContent,'Новый объект');
 assert.deepEqual(opts.map(n=>n.textContent),['мм','см','м']);
 assert.equal(subject.checked,true);assert.equal(customer.value,'synthetic-customer');assert.equal(confirm.checked,true);
 assert.equal(unit.value,'cm');assert.deepEqual(opts.map(n=>n.attrs.value),['mm','cm','m']);assert.equal(input.files[0],file);
 assert.equal(find('photoPanel.grantCopy').attrs.value,'grant');assert.equal(find('photoPanel.revokeCopy').attrs.value,'revoke');
 assert.equal(img.attrs.id,'workPhotoQuestionImage');assert.equal(img.attrs.referrerpolicy,'no-referrer');
 assert.equal(Object.hasOwn(img.attrs,'src'),false);assert.equal(Object.hasOwn(copy.attrs,'src'),false);
});
