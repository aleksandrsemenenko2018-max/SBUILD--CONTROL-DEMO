import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';
import { mountErrorJournal } from '../modules/error-journal.js';

test('error journal localizes empty and unavailable distinctly without refetching on locale change', async () => {
  const attrs = new Map(), nodes = [];
  const status = {setAttribute:(k,v)=>attrs.set(k,v), getAttribute:k=>attrs.get(k), removeAttribute:k=>attrs.delete(k)};
  const list = {replaceChildren(){nodes.length=0;},append(node){nodes.push(node);}};
  const doc = {documentElement:{},addEventListener(){},createElement:()=>({}),
    querySelectorAll:s=>s==='[data-i18n]'&&attrs.has('data-i18n')?[status]:[]};
  const panel = {ownerDocument:doc,querySelector:s=>s==='ul'?list:status,
    addEventListener(_,handler){this.toggle=handler;}};
  const i18n=mountAppLanguage({document:doc,storage:null});
  const calls=[];
  let reply={data:[]};
  const journal=mountErrorJournal({panel,getAdmin:()=> 'owner',
    db:{async rpc(...args){calls.push(args);return reply;}}});
  journal.sync();panel.open=true;
  i18n.setLanguage('en');await panel.toggle();
  assert.equal(status.textContent,'The error log is empty.');
  i18n.setLanguage('ru');assert.equal(status.textContent,'Журнал пуст.');
  assert.equal(calls.length,1);
  reply={error:Error('private detail')};await panel.toggle();
  assert.equal(status.textContent,'Журнал недоступен.');
  i18n.setLanguage('uk');assert.equal(status.textContent,'Журнал недоступний.');
  assert.equal(calls.length,2);
  reply={data:[{occurred_at:'2026-12-01',module:'orders',error_code:'E1'}]};await panel.toggle();
  i18n.setLanguage('en');
  assert.equal(status.textContent,'');
  assert.equal(nodes[0].textContent,'2026-12-01 · orders · E1');
  assert.deepEqual(calls,Array.from({length:3},()=>['sbuild_recent_error_journal',{}, {get:true}]));
});
