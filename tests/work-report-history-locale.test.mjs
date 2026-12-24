import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';
import {mountWorkReportHistory} from '../modules/work-report-history.js';

test('report history captions follow language in place without changing audit values, timestamps or order', async () => {
  const elements=[];
  const doc={documentElement:{},addEventListener(){},
    querySelectorAll(selector){return selector==='[data-i18n]'?elements.filter(e=>e.getAttribute('data-i18n')):[];},
    createElement(tag){
      const attrs=new Map();
      const node={tag,ownerDocument:doc,children:[],isConnected:true,textContent:'',
        get childElementCount(){return this.children.length;},
        append(...children){this.children.push(...children);},replaceChildren(){this.children=[];},
        addEventListener(type,listener){this[type]=listener;},
        setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k);},removeAttribute(k){attrs.delete(k);}};
      elements.push(node);return node;
    }};
  const locale=mountAppLanguage({document:doc,storage:null});
  const row=doc.createElement('article');
  const changes={description:{before:'Original {name}',after:'Нове <literal>'},quantity:{before:2,after:0},custom_flag:{before:null,after:{x:'текст'}}};
  const records=[{id:4,recorded_at:'2026-12-23T10:30:00Z',action:'update',actor_id:'QA {name}',changes},
    {id:3,recorded_at:'2026-12-22T08:00:00Z',action:'insert',actor_id:null,changes:{status:{before:null,after:'submitted'}}}];
  let resolvePage;
  const queryCalls=[];
  const sb={from(table){
    const query={table};
    return {select(){return this;},eq(field,value){query.field=field;query.value=value;return this;},
      order(field,options){query.order=[field,options];return this;},limit(limit){query.limit=limit;return this;},
      then(resolve,reject){queryCalls.push(query);return new Promise(res=>{resolvePage=res;}).then(resolve,reject);}};
  }};
  mountWorkReportHistory(row,{id:'report-id'},{sb,canRead:()=>true});
  const details=row.children[0],[summary,status,list,more]=details.children;
  details.open=true;details.toggle();
  locale.setLanguage('ru');
  assert.equal(summary.textContent,'Журнал отчёта');
  assert.equal(status.textContent,'Загружаем журнал…');
  assert.equal(more.textContent,'Показать предыдущие записи');
  await Promise.resolve();resolvePage({data:records});
  for(let i=0;i<6;i++)await Promise.resolve();
  const visible=node=>typeof node==='string'?node:node.textContent+node.children.map(visible).join('');
  const dates=records.map(r=>new Date(r.recorded_at).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv'}));
  const originalRows=list.children.slice();
  for(const [lang,labels] of [
    ['uk',['Журнал звіту','Змінено','Створено','Система','Опис','Обсяг','Стан']],
    ['ru',['Журнал отчёта','Изменено','Создано','Система','Описание','Объём','Состояние']],
    ['en',['Report history','Updated','Created','System','Description','Quantity','Status']],
  ]){
    locale.setLanguage(lang);
    const [first,second]=list.children;
    assert.equal(summary.textContent,labels[0]);
    assert.equal(visible(first).startsWith(dates[0]+' · '+labels[1]+' · QA {name}'),true);
    assert.equal(visible(second).startsWith(dates[1]+' · '+labels[2]+' · '+labels[3]),true);
    assert.deepEqual(first.children.at(-1).children.map(visible),[labels[4],'Original {name} → Нове <literal>',labels[5],'2 → 0','custom_flag','— → {"x":"текст"}']);
    assert.deepEqual(second.children.at(-1).children.map(visible),[labels[6],'— → submitted']);
    assert.equal(status.textContent,'');
    assert.deepEqual(list.children,originalRows);
  }
  assert.deepEqual(queryCalls,[{table:'sbuild_work_report_history',field:'report_id',value:'report-id',order:['id',{ascending:false}],limit:30}]);
});
