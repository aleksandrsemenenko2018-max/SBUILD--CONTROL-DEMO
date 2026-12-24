import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountAppLanguage } from '../modules/app-language.js';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
test('localized material limit and progress fallback keep server error and raw quantity/name',()=>{
 const nodes=[];
 class Node{
  constructor(){this.attrs=new Map();this.children=[];this._text='';this.style={};nodes.push(this)}
  get childElementCount(){return this.children.length}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
  set textContent(x){this._text=String(x);this.children=[]}
  append(x){this.children.push(x)}
  getAttribute(k){return this.attrs.get(k)??null}
  setAttribute(k,v){this.attrs.set(k,v)}
  removeAttribute(k){this.attrs.delete(k)}
 }
 const document={documentElement:{},querySelectorAll(s){return s==='[data-i18n]'?nodes.filter(n=>n.attrs.has('data-i18n')):[]},createElement(){return new Node()},addEventListener(){},removeEventListener(){}};
 const i18n=mountAppLanguage({document,storage:null});
 const output={controlWork:new Node(),controlMaterial:new Node()},e=id=>output[id],message=new Node();
 const start=app.indexOf(' const error=[z,w,m,q,qualityReports].find'),end=app.indexOf('\n fill("controlZone"',start);
 const fail=new Function('z','w','m','q','qualityReports','message','e','i18n',app.slice(start,end));
 fail({}, {error:{message:'exact upstream error'}},{},{}, {},message,e,i18n);
 i18n.setLanguage('en');
 assert.equal(message.textContent,'exact upstream error');
 assert.equal(output.controlWork.textContent,'Work progress unavailable.');
 const reset=app.indexOf(' i18n.setPlainText(e("controlWork"),"");\n const actor=user?.id;');
 assert.ok(reset>=0);
 new Function('e','i18n',app.slice(reset,app.indexOf('\n const actor',reset)))(e,i18n);
 i18n.setLanguage('ru');assert.equal(output.controlWork.textContent,'');
 const first=app.indexOf(' const materials=e("controlMaterial");'),last=app.indexOf(' const list=e("controlQuality");',first);
 const render=new Function('e','document','i18n','m',app.slice(first,last)).bind(null,e,document,i18n);
 render({data:[]});assert.equal(output.controlMaterial.textContent,'Лимиты материалов не установлены.');
 render({data:[{material_name:'Raw name',consumed_quantity:'10.5',planned_quantity:'10',unit:'kg'}]});
 i18n.setLanguage('en');
 assert.equal(output.controlMaterial.textContent,'Raw name · 10.5/10 kg · OVERRUN +0.5');
 assert.equal(output.controlMaterial.children[0].style.color,'#ff9d8c');
 render({data:[{material_name:'Raw name',consumed_quantity:'3',planned_quantity:'10',unit:'kg'}]});
 i18n.setLanguage('ru');assert.equal(output.controlMaterial.textContent,'Raw name · 3/10 kg');
});
