import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getAppLanguage, localizedUi, mountAppLanguage, translateAppText } from '../modules/app-language.js';
import { estimateMaterialDraft } from '../modules/material-request-draft.js';

test('estimate editor choices, import confirmation and print command follow language without altering selected objects or edited rates', t => {
  const source=readFileSync(new URL('../modules/pdf-estimate-ui.js',import.meta.url),'utf8');
  const editor=source.slice(source.indexOf('function field('),source.indexOf("procurement.addEventListener('change'"));
  const draw=source.slice(source.indexOf('function drawRows()'),source.indexOf('export function resetPdfEstimate'));
  const classifier=source.slice(source.indexOf('export function mountPlanClassification'),source.indexOf('export function mountProjectEstimateImports')).replace('export function','function');
  assert.ok(editor.includes('function updateEstimateChoices()')&&draw.includes('updateEstimateChoices()'));
  const elements=[];
  const doc={documentElement:{},addEventListener(){},
    querySelectorAll(selector){return elements.filter(e=>e.getAttribute(selector.slice(1,-1))!==null);},
    createElement(tag){
      const attrs=new Map(), selectors=new Map();
      const node={tag,ownerDocument:doc,children:[],textContent:'',value:'',classList:{toggle(){}},dataset:{},
        get options(){return this.children;},get childElementCount(){return this.children.length;},
        setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k)??null;},removeAttribute(k){attrs.delete(k);},
        append(...children){this.children.push(...children);},add(child){this.append(child);},
        replaceChildren(...children){this.children=children;},addEventListener(type,listener){this[type]=listener;},
        insertCell(){const cell=doc.createElement('td');this.append(cell);return cell;},
        querySelector(selector){
          if(selector==='input[type="checkbox"]')return this.children[0].children[0];
          if(!selectors.has(selector))selectors.set(selector,doc.createElement('div'));
          return selectors.get(selector);
        }};
      elements.push(node);return node;
    }};
  const language=mountAppLanguage({document:doc,storage:null});
  const Option=function(text,value){const option=doc.createElement('option');option.textContent=text;option.value=value;return option;};
  const priorOption=globalThis.Option;globalThis.Option=Option;
  t.after(()=>{globalThis.Option=priorOption;});
  const rows=[{label:'Робота {name}',unit:'м²',quantity:'5',kind:'work',workerRate:'70',customerRate:'100',approved:true},
    {label:'Матеріал <literal>',unit:'кг',quantity:'2.5',kind:'material',workerRate:'0',customerRate:'40',approved:true}];
  const work=doc.createElement('select'),procurement=doc.createElement('select'),openProcurement=doc.createElement('button'),output=doc.createElement('table');
  const drawRows=new Function('document','rows','materialWork','procurement','openProcurement','output','getAppLanguage','localizedUi','Option','estimateMaterialDraft','describeEstimateCandidateSource',
    editor+draw+'\nreturn drawRows;')(doc,rows,work,procurement,openProcurement,output,getAppLanguage,localizedUi,Option,estimateMaterialDraft,()=> 'Literal source');
  drawRows();
  const field=output.children[0].children[4].children[0],customer=output.children[0].children[5].children[0],approval=output.children[0].children[0].children[0];
  field.value='81.25';field.input();customer.value='110.5';customer.input();
  work.value='0';procurement.value='1';
  const panel=doc.createElement('section'), form=panel.querySelector('form');
  const project=doc.createElement('select'),consent=doc.createElement('input'),pdfInput=doc.createElement('input');
  form.elements={project,consent};doc.getElementById=()=>panel;
  const updateProjects=new Function('document','rows','sourceReferences','pdfInput','localizedUi','Option',classifier+'\nreturn mountPlanClassification;')(doc,rows,[],pdfInput,localizedUi,Option)(()=>{throw Error('No AI call expected');});
  updateProjects([{id:'p1',name:'Об’єкт 1'},{id:'p2',name:'Object {name}'}]);project.value='p2';
  const originalRows=output.children.slice(),originalChoices=[work.children[1],procurement.children[1],project.children[2]];
  const confirmLine=source.split('\n').find(l=>l.includes('rows.length && !window.confirm(')&&l.includes('імпортованими')||l.includes("rows.length && !window.confirm(statusUi().translate('replaceImport'))"));
  const printStart=source.indexOf("      const print = doc.createElement('button');");
  const printEnd=source.indexOf("      print.onclick",printStart);
  const makePrint=new Function('doc','output','getAppLanguage','translateAppText',source.slice(printStart,printEnd)+'\nreturn print;');
  const prompts=[];
  const checkReplace=new Function('rows','window','statusUi',confirmLine);
  for(const [locale,labels] of [
    ['ru',['Выберите согласованную работу','Выберите согласованный материал','Расценка исполнителя · 1','Заменить открытую смету импортированными строками?','Печать / сохранить PDF']],
    ['en',['Choose approved work','Choose an approved material','Worker rate · 1','Replace the open estimate with the imported lines?','Print / save PDF']],
    ['uk',['Оберіть погоджену роботу','Оберіть погоджений матеріал','Розцінка виконавця · 1','Замінити відкритий кошторис імпортованими рядками?','Друкувати / зберегти PDF']],
  ]){
    language.setLanguage(locale);
    checkReplace(rows,{confirm(message){prompts.push(message);return false;}},()=>localizedUi(doc,'estimateAnalysis'));
    const print=makePrint(doc,output,getAppLanguage,translateAppText);
    assert.deepEqual([work.children[0].textContent,procurement.children[0].textContent,field.getAttribute('aria-label'),prompts.at(-1),print.textContent],labels);
    assert.equal(print.lang,locale);
    assert.deepEqual([work.value,procurement.value,project.value],['0','1','p2']);
    assert.deepEqual([field.value,customer.value,approval.checked],['81.25','110.5',true]);
    assert.deepEqual([rows[0].workerRate,rows[0].customerRate,rows[0].approved],['81.25','110.5',true]);
    assert.deepEqual([work.children[1].textContent,procurement.children[1].textContent,project.children[2].textContent],['Робота {name} · 5 м²','Матеріал <literal> · 2.5 кг','Object {name}']);
    assert.equal(output.children[0],originalRows[0]);assert.equal(output.children[1],originalRows[1]);
    assert.equal(work.children[1],originalChoices[0]);assert.equal(procurement.children[1],originalChoices[1]);assert.equal(project.children[2],originalChoices[2]);
  }
});
