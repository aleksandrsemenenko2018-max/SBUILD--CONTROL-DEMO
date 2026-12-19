import assert from 'node:assert/strict';
import test from 'node:test';
import {mountTransportForecast} from '../modules/transport-forecast.js';

test('verified transport plan stays visible without an unavailable actual-expense source', async () => {
 const node=()=>({children:[],textContent:'',hidden:false,
  append(x){this.children.push(x);},add(x){this.children.push(x);},replaceChildren(){this.children=[];},
  get length(){return this.children.length;},get childElementCount(){return this.children.length;}
 });
 const status=node(), list=node(), add={reset(){},addEventListener(){}};
 const match={elements:{forecast:node(),actual:node()},addEventListener(){}};
 const nodes={'[data-forecast-form]':add,'[data-forecast-match]':match,ul:list,'[role=status]':status};
 let refresh;
 const panel={open:true,ownerDocument:{createElement:node},querySelector:key=>nodes[key],
  addEventListener(event,callback){if(event==='toggle')refresh=callback;}};
 const calls=[];
 let mode='missingActual', scope={actor:'owner',projectId:'project-a'}, release;
 const sb={from(table){
  return {select(){return this;},eq(){return this;},order(){return this;},async limit(){
   calls.push(table);
   if(table==='sbuild_project_finance_history') {
    if(mode==='missingActual') return {data:null,error:new Error('Synthetic unavailable actual rows')};
    return {data:[]};
   }
   if(mode==='missingForecast') throw new Error('Synthetic unavailable forecast rows');
   if(mode==='pending') await new Promise(resolve=>{release=resolve;});
   return {data:[{id:'plan-a',planned_on:'2026-12-25',description:'Тестовий виїзд',
    planned_cents:'12345',actual_cents:'0',remaining_cents:'12345'}]};
  }};
 }};
 const controller=mountTransportForecast({sb,panel,getScope:()=>scope});
 await refresh();
 assert.deepEqual(calls,['sbuild_project_transport_reconciliation','sbuild_project_finance_history']);
 assert.equal(list.children.length,1);
 assert.match(list.children[0].textContent,/Тестовий виїзд · План 123,45/u);
 assert.doesNotMatch(list.children[0].textContent,/Факт|Залишок/u);
 assert.equal(status.textContent,'Прогноз завантажено. Фактичні витрати не вдалося звірити.');
 assert.equal(match.hidden,true);
 assert.equal(match.elements.forecast.length,0);
 assert.equal(match.elements.actual.length,0);

 mode='missingForecast';
 await refresh();
 assert.equal(list.children.length,0);
 assert.equal(match.hidden,true);
 assert.equal(status.textContent,'Звірка транспорту недоступна.');

 mode='pending';
 const pending=refresh();
 panel.open=false;
 scope={actor:'owner',projectId:'project-b'};
 controller.sync();
 release();
 await pending;
 assert.equal(list.children.length,0);
 assert.equal(status.textContent,'');
});
