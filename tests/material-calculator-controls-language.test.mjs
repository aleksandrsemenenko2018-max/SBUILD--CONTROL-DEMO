import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountAppLanguage, translateAppText } from '../modules/app-language.js';
import { materialCalculators } from '../modules/material-calculator.js';
import { mountMaterialCalculator } from '../modules/material-calculator-ui.js';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');

test('all calculator option and field captions localize without recreating inputs or changing transferred draft',()=>{
 const nodes=[];
 class Node{
  constructor(tag){this.tag=tag;this.attrs=new Map();this.children=[];this._text='';this.value='';this.handlers={};this.classList={add(){},remove(){}};nodes.push(this)}
  get childElementCount(){return this.children.filter(x=>typeof x==='object').length}
  get textContent(){return this._text+this.children.map(x=>typeof x==='string'?x:x.textContent).join('')}
  set textContent(v){this._text=String(v);this.children=[]}
  append(...values){this.children.push(...values)}
  add(node){this.append(node);if(!this.value)this.value=node.value}
  replaceChildren(){this.children=[];this._text='';this.value=''}
  getAttribute(k){return this.attrs.get(k)??null}
  setAttribute(k,v){this.attrs.set(k,v)}
  removeAttribute(k){this.attrs.delete(k)}
  addEventListener(k,fn){this.handlers[k]=fn}
  focus(){}
  emit(k){this.handlers[k]?.({target:this,preventDefault(){}})}
 }
 const ids=['materialCalculatorForm','materialCalculatorFields','materialCalculatorResult','materialCalculatorGuidance','materialCalculatorRequestChoices','materialCalculatorRequestMode','materialCalculatorTransfer','matRequestForm','matRequestDraftStatus','matZone','sbuildMaterials'];
 const map=Object.fromEntries(ids.map(id=>[id,new Node(id)]));
 const kind=new Node('select'),reserve=new Node('input');reserve.value='0';map.materialCalculatorForm.elements={kind,reserve};
 map.matRequestForm.elements={material:new Node('input'),unit:new Node('input'),qty:new Node('input')};
 const document={documentElement:{},getElementById:id=>map[id],createElement:tag=>new Node(tag),querySelector:()=>null,querySelectorAll:s=>s==='[data-i18n]'?nodes.filter(n=>n.attrs.has('data-i18n')):[],addEventListener(){},removeEventListener(){}};
 class Option extends Node{constructor(text,value){super('option');this.textContent=text;this.value=value}}
 class FormData{constructor(){this.values=[['reserve',reserve.value],...map.materialCalculatorFields.children.map(x=>[x.children[1].name,x.children[1].value])]}[Symbol.iterator](){return this.values[Symbol.iterator]()}}
 const originals={document:globalThis.document,window:globalThis.window,Option:globalThis.Option,FormData:globalThis.FormData};
 Object.assign(globalThis,{document,window:{confirm:()=>true},Option,FormData});
 try{
  const ui=mountAppLanguage({document,storage:null});
  mountMaterialCalculator();
  assert.deepEqual(kind.children.map(x=>x.value),Object.keys(materialCalculators));
  for(const [id,calculator] of Object.entries(materialCalculators)){
   const option=kind.children.find(x=>x.value===id);
   ui.setLanguage('uk');assert.equal(option.textContent,calculator.label);
   kind.value=id;kind.emit('change');
   const inputs=map.materialCalculatorFields.children.map(x=>x.children[1]);
   assert.deepEqual(inputs.map(x=>x.name),calculator.fields.map(x=>x.name));
   for(const [index,field] of calculator.fields.entries()){
    const caption=map.materialCalculatorFields.children[index].children[0];
    assert.equal(caption.textContent,field.label);
    assert.equal(inputs[index].required,!field.optional);
    if(!field.multiline){assert.equal(inputs[index].min,field.whole&&!field.nonnegative?'1':'0');assert.equal(inputs[index].step,field.whole?'1':'any')}
    else assert.equal(inputs[index].placeholder,field.placeholder);
    inputs[index].value='7';
   }
   ui.setLanguage('en');assert.equal(option.textContent,translateAppText('en','materialCalc.kind.'+id));
   for(const [index,field] of calculator.fields.entries()){
    const caption=map.materialCalculatorFields.children[index].children[0];
    assert.ok(caption.getAttribute('data-i18n')?.startsWith('materialCalc.field.'));
    assert.equal(caption.textContent,translateAppText('en',caption.getAttribute('data-i18n')));
    assert.equal(map.materialCalculatorFields.children[index].children[1],inputs[index]);assert.equal(inputs[index].value,'7');
   }
   assert.equal(kind.value,id);
  }
  kind.value='concrete';kind.emit('change');
  const inputs=map.materialCalculatorFields.children.map(x=>x.children[1]);inputs[0].value='8';inputs[1].value='125';reserve.value='10';
  map.materialCalculatorForm.emit('submit');ui.setLanguage('ru');map.materialCalculatorTransfer.emit('click');
  assert.equal(map.materialCalculatorRequestMode.value,'measured');
  assert.equal(map.matRequestForm.elements.material.value,'Бетонна суміш');
  assert.equal(map.matRequestForm.elements.unit.value,'м³');assert.equal(map.matRequestForm.elements.qty.value,'1.1');
  for(const marker of ['materialCalc.heading','materialForms.material','materialCalc.reserve','materialCalc.calculate','materialCalc.requestQuantity','materialCalc.transfer'])assert.ok(app.includes('data-i18n="'+marker+'"'));
 }finally{Object.assign(globalThis,originals)}
});
