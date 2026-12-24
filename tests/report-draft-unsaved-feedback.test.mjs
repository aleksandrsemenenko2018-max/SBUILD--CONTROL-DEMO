import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../modules/report-draft.js',import.meta.url),'utf8');

function scenario(mount, equal) {
  let stored, failSave=false, input;
  const sessionStorage={
    getItem:()=>stored ?? null,
    setItem:(_key,value)=>{ if(failSave) throw Error('QuotaExceededError'); stored=value; }
  };
  const description={name:'description',value:'First saved detail'};
  const issue={name:'report_issue_body',value:'First saved note'};
  const price={name:'worker_rate',value:'10'};
  const project={value:'a',addEventListener(){}};
  const zone={value:'z',addEventListener(){}};
  const form={elements:{description},querySelector:id=>id==='#reportProject'?project:zone,
    addEventListener:(name,fn)=>{if(name==='input')input=fn;}};
  class FormData {
    get(name){return name==='report_issue_body'?issue.value:'';}
    getAll(name){return {unit:['м²'],quantity:['2'],measureDescription:['']}[name] ?? [];}
  }
  const status={}, save={};
  mount({sessionStorage,FormData,crypto:{randomUUID:()=> 'synthetic'}},
    {form,measureBox:{},status,save,restore:{},remove:{}}).setActor('worker');
  save.onclick();
  const saved='Чернетку збережено в цій вкладці без розцінок і файлів.';
  const dirty='Попередню чернетку збережено. Нові зміни ще не збережено.';
  equal(status.textContent,saved);
  const before=stored;
  input({target:price});
  equal(status.textContent,saved);
  issue.value='Edited note';
  input({target:issue});
  equal(status.textContent,dirty);
  equal(stored,before);
  save.onclick();
  equal(status.textContent,saved);
  equal(JSON.parse(stored).issue.description,'Edited note');
  failSave=true;
  description.value='Unstored detail';
  save.onclick();
  input({target:description});
  equal(status.textContent,'Браузер не дозволив зберегти чернетку.');
}

const mount=(globals,props)=>new Function('sessionStorage','FormData','crypto',
  source.replace(/^export /gm,'')+'\nreturn mountReportDraft;')(
    globals.sessionStorage,globals.FormData,globals.crypto)(props);

test('an edit marks the old report draft save as historical without touching storage', () => scenario(mount,assert.equal));
