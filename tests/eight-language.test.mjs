import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';
import { mountOwnerDailySummary } from '../modules/owner-daily-summary.js';
import { mountStaffNicknames } from '../modules/staff-nicknames.js';
import { mountAdditionalWorkProposals } from '../modules/additional-work-proposals.js';
import { mountReportEstimateLink } from '../modules/report-estimate-link.js';

function fixture(t) {
  const nodes = [], ids = new Map();
  const doc = {
    documentElement: {}, addEventListener() {},
    querySelectorAll: selector => nodes.filter(n => n.getAttribute(selector.slice(1,-1))),
    getElementById(id) { if (!ids.has(id)) ids.set(id, node()); return ids.get(id); },
    createElement: () => node(),
  };
  function node() {
    const attrs = new Map(), selectors = new Map();
    const el = {
      ownerDocument: doc, style: {}, dataset: {}, value: '', children: [], classList: {add(){},toggle(){}},
      addEventListener(type, listener) { this[type] = listener; },
      append(...items) { this.children.push(...items); },
      add(item) { this.append(item); },
      replaceChildren(...items) { this.children = items; this.value = ''; },
      get childElementCount() { return this.children.length; },
      setAttribute: (key,val) => attrs.set(key,val), getAttribute: key => attrs.get(key),
      removeAttribute: key => attrs.delete(key), reset() {},
      querySelector(selector) {
        if (!selectors.has(selector)) selectors.set(selector,node());
        return selectors.get(selector);
      },
    };
    nodes.push(el);
    return el;
  }
  globalThis.document = doc;
  globalThis.Option = function(textContent, value) { return Object.assign(node(), {textContent, value}); };
  t.after(() => { delete globalThis.document; delete globalThis.Option; });
  const language = mountAppLanguage({document:doc, storage:null});
  return { node, id:doc.getElementById, switchTo:language.setLanguage };
}

test('daily counts and Kyiv date repaint without changing project names or reloading', async t => {
  const { id, switchTo } = fixture(t);
  let calls = 0;
  const view = mountOwnerDailySummary({rpc() {
    calls++;
    return {data:[{summary_day:'2026-05-01',project_name:'Мій {name}',open_tasks:0}]};
  }});
  view.setAccess(true);
  await id('ownerDailySummaryRefresh').click();
  const [title, counts] = id('ownerDailySummaryProjects').children[0].children;
  assert.equal(counts.children[0].textContent,'Відкриті завдання: 0');
  switchTo('ru');
  assert.equal(counts.children[0].textContent,'Открытые задачи: 0');
  switchTo('en');
  assert.equal(id('ownerDailySummaryStatus').textContent,'01.05.2026 · Kyiv time');
  assert.equal(counts.children[0].textContent,'Open tasks: 0');
  assert.equal(title.textContent,'Мій {name}');
  view.setAccess(false);
  switchTo('uk');
  assert.equal(id('ownerDailySummaryStatus').textContent,'');
  assert.equal(calls,1);
});

test('nickname acknowledgement repaints without overwriting the next input', async t => {
  const { node, switchTo } = fixture(t);
  const own = node(), add = node(), form = own.querySelector('form');
  form.elements = {nickname:{value:'@q_a'}};
  mountStaffNicknames({rpc:async()=>({data:'q_a'})},own,add,()=>({actor:'u',role:'worker'}));
  await form.onsubmit({preventDefault(){}});
  form.elements.nickname.value = '@next';
  switchTo('ru');
  assert.equal(own.querySelector('[role=status]').textContent,'Ваш ник: @q_a');
  switchTo('en');
  assert.equal(own.querySelector('[role=status]').textContent,'Your nickname: @q_a');
  assert.equal(form.elements.nickname.value,'@next');
});

test('additional work keeps literal proposal and reviewer input while translating decisions', async t => {
  const { node, switchTo } = fixture(t);
  const panel = node(), chooser = panel.querySelector('[data-additional-project]');
  const row = {zone_id:'z',description:'<b>{name}</b>',unit:'м²',quantity:3,status:'proposed',proposed_by:'w'};
  const db = {from(table) {
    const data = table === 'sbuild_zones' ? [{id:'z',name:'Зала'}] : [row];
    return {select(){return this;},eq(){return this;},order(){return this;},limit(){return {data};},data};
  }};
  const view = mountAdditionalWorkProposals(db,panel,()=>({actor:'a',role:'owner',projects:[{id:'p',name:'Замовник'}]}));
  await view.sync();
  panel.open = true;
  chooser.value = 'p';
  await view.sync();
  const [summary, decision] = panel.querySelector('ol').children[0].children;
  const [caption, input] = decision.children[0].children;
  input.value = 'Погодити?';
  switchTo('en');
  assert.equal(summary.textContent,'Зала · <b>{name}</b> · 3 м² · Submitted');
  assert.equal(caption.textContent,'Reason for the decision');
  assert.equal(chooser.children[0].textContent,'Select a project');
  switchTo('ru');
  assert.equal(decision.children[1].textContent,'Согласовать предложение');
  assert.equal(chooser.children[1].textContent,'Замовник');
  assert.equal(input.value,'Погодити?');
});

test('estimate option and stale warning retain explicit selection when changing language', async t => {
  const { node, switchTo } = fixture(t);
  const panel = node(), select = panel.querySelector('[data-estimate-item]');
  let data = [{id:'ref',description:'Стіна',unit:'м²'}];
  const view = mountReportEstimateLink({rpc:async()=>({data})},panel,()=>({actor:'a',project:'p',zone:'z'}));
  const load = panel.querySelector('[data-load-estimate-items]').onclick;
  await load();
  select.value = 'ref';
  switchTo('en');
  assert.equal(select.children[0].textContent,'No link');
  assert.equal(select.children[1].textContent,'Стіна · м² · ref');
  data = [];
  await load();
  switchTo('ru');
  assert.equal(select.value,'ref');
  assert.equal(select.children[1].textContent,'Выбранная позиция не подтверждена');
  assert.equal(select.children[1].disabled,true);
  assert.throws(()=>view.dataFor(['м²']), /Обновите позиции сметы/);
});

import { mountEstimateImportPanel } from '../modules/estimate-import-panel.js';
import { mountWorkPhotoQuestions } from '../modules/work-photo-questions.js';
import { mountProjectTransportTrips } from '../modules/project-transport-trips.js';

test('matching controls and accessible labels retain exact work, zone and version', async t => {
  const { node, switchTo } = fixture(t);
  const panel = node(), control = key => panel.querySelector('[data-estimate-' + key + ']');
  const item = {label:'Робота {name}',quantity:4,unit:'м²',kind:'work',row_number:1,candidates:[]};
  const saved = {project_id:'p',import_id:'i',version:3,title:'Моя назва',rows:[item]};
  let calls = 0;
  const db = {
    rpc(name) {
      calls++;
      if (name === 'sbuild_get_estimate_import') return {data:saved};
      if (name === 'sbuild_review_approved_import_work_link') return {data:{...saved,is_latest:true}};
      return {data:[saved]};
    },
    from(){return {select(){return this;},eq(){return this;},order(){return this;},
      maybeSingle(){return {data:{approved_at:'2026-01-01'}};},limit(){return {data:[{id:'z',name:'Кімната'}]};}};},
  };
  const view = mountEstimateImportPanel({db,panel,editor:{rows:()=>[],replace(){},clear(){}},
    getState:()=>({user:{id:'u'},profile:{role:'owner',active:true},projects:[{id:'p',name:'Об’єкт'}]})});
  view.sync();
  for (const [key, value] of [['project','p'],['import','i'],['version','3'],['open'],['check-approval'],['review-work-link']]) {
    const el = control(key);
    if (value) { el.value = value; el.change(); } else el.click();
    await new Promise(resolve=>setImmediate(resolve));
  }
  const [zone,create] = control('work-link-rows').children[1].children;
  zone.value = 'z';
  switchTo('en');
  assert.equal(zone.getAttribute('aria-label'),'Zone for new draft: Робота {name}');
  assert.equal(create.textContent,'Create draft item');
  assert.equal(control('version').children[1].textContent,'Version 3');
  switchTo('ru');
  assert.equal(zone.children[0].textContent,'Выберите зону');
  assert.equal(zone.children[1].textContent,'Кімната');
  assert.equal(zone.value,'z');
  assert.equal(control('title').value,'Моя назва');
  assert.equal(calls,4);
});

test('private photo question validation repaints without changing the note or posting', async t => {
  const { node,switchTo } = fixture(t);
  const panel = node(), image = node();
  panel.querySelectorAll = () => [];
  image.parentElement = node();
  image.after = () => {};
  globalThis.getComputedStyle = () => ({position:'relative'});
  globalThis.ResizeObserver = class { observe() {} };
  t.after(()=>{delete globalThis.getComputedStyle; delete globalThis.ResizeObserver;});
  const query = {select(){return this;},eq(){return this;},order(){return this;},limit(){return {data:[]};}};
  const view = mountWorkPhotoQuestions({sb:{from:()=>query},panel,image,
    getScope:()=>({actor:'u',role:'worker',photoId:'photo'})});
  await view.refresh();
  const note = panel.querySelector('[data-photo-note]'), status = panel.querySelector('[role=status]');
  note.value = 'Де? {name}';
  switchTo('ru');
  assert.equal(status.textContent,'Вопросов к этому фото пока нет.');
  await panel.querySelector('[data-photo-save]').onclick();
  switchTo('en');
  assert.equal(status.textContent,'Place a marker within the photo and enter your question.');
  assert.equal(note.value,'Де? {name}');
});

test('trip reversal label and project fallback repaint while names and input remain literal', async t => {
  const { node,switchTo } = fixture(t);
  const panel = node(), form = panel.querySelector('form');
  panel.querySelectorAll = () => [];
  form.elements = Object.fromEntries(['origin','destination','charged','occurredOn','amount','description'].map(key=>[key,node()]));
  const query = {select(){return this;},or(){return this;},order(){return this;},limit(){return {data:[
    {from_project_id:'p',to_project_id:'other',charge_project_id:'p',amount_cents:101,occurred_on:'2026-12-01',
      description:'Замовник {name}',reversed:true},
  ]};}};
  const view = mountProjectTransportTrips({sb:{from:()=>query},panel,getProjectId:()=> 'p',
    getState:()=>({user:{id:'u'},profile:{active:true,role:'owner'},projects:[{id:'p',name:'Мій об’єкт'}]})});
  panel.open = true;
  await view.refresh();
  form.elements.description.value = 'Нова поїздка';
  const [trip, state] = panel.querySelector('ul').children[0].children;
  switchTo('en');
  assert.match(trip.textContent,/Мій об’єкт → Unavailable project · Charged to: Мій об’єкт.*Замовник \{name\}/);
  assert.equal(state.textContent,' · Reversed');
  switchTo('ru');
  assert.match(trip.textContent,/Недоступный объект/);
  assert.equal(form.elements.description.value,'Нова поїздка');
});

import { mountMaterialCustody } from '../modules/material-custody-ui.js';

test('custody controls translate without touching material, unit or quantity input', async t => {
  const {node,switchTo} = fixture(t);
  const panel = node();
  const query = {select(){return this;},eq(){return this;},order(){return this;},data:[
    {movement_id:'1',material_name:'Мій {name}',worker_id:'w',unit:'кг',quantity:2,settled_quantity:0},
  ]};
  const view = mountMaterialCustody({from:()=>query},panel,()=>({actor:'w',role:'worker',project:'p'}));
  await view.refresh();
  const [description,form] = panel.children[3].children[0].children;
  const [caption,quantity] = form.children[0].children;
  quantity.value = '0.125';
  switchTo('ru');
  assert.equal(caption.textContent,'Количество');
  switchTo('en');
  assert.equal(form.children[1].textContent,'Record usage');
  assert.equal(description.textContent,'Мій {name} · 2 кг');
  assert.equal(quantity.value,'0.125');
});
