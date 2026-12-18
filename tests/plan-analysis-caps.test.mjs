import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';
import { mountPlanAnalysisCaps } from '../modules/plan-analysis-caps.js';

test('the submitted quota is not editable until a matching save result returns', async () => {
  const deployment = { valueAsNumber: 19 };
  const personal = { valueAsNumber: 2 };
  const save = {};
  const form = { elements: { deployment, personal }, querySelector: () => save,
    reset() {}, checkValidity: () => true };
  const status = {};
  const counts = {};
  const panel = {
    querySelector: selector => ({ form, '[role=status]': status, '[data-plan-analysis-counts]': counts })[selector],
  };
  const row = { deployment_cap: 12, actor_cap: 1, deployment_reserved: '4', actor_reserved: '1' };
  const saves = [];
  const db = { rpc(name, settings) {
    if (name === 'sbuild_get_plan_analysis_caps') return Promise.resolve({ data: [row] });
    return new Promise(resolve => saves.push({ settings, resolve }));
  } };
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const controller = mountPlanAnalysisCaps(db, panel, () => 'owner');
  controller.sync();
  panel.open = true;
  panel.ontoggle();
  await tick();
  assert.equal(form.hidden, false);

  form.onsubmit({ preventDefault() {} });
  assert.deepEqual([deployment.disabled, personal.disabled, save.disabled], [true, true, true]);
  assert.deepEqual(saves[0].settings, { p_deployment_cap: 19, p_actor_cap: 2 });
  saves[0].resolve({ data: [row] });
  await tick();
  assert.match(status.textContent, /Не вдалося підтвердити/);
  assert.deepEqual([deployment.disabled, personal.disabled, save.disabled], [false, false, false]);

  form.onsubmit({ preventDefault() {} });
  saves[1].resolve({ data: [{ ...row, deployment_cap: 19, actor_cap: 2 }] });
  await tick();
  assert.equal(status.textContent, 'Ліміти збережено.');
  assert.deepEqual([deployment.value, personal.value], ['19', '2']);
  assert.deepEqual([deployment.disabled, personal.disabled, save.disabled], [false, false, false]);
});

test('impossible reservation counts do not confirm quota save or overwrite pending inputs', async () => {
  const deployment = { valueAsNumber: 1, value: '' }, personal = { valueAsNumber: 1, value: '' };
  const save = {}, status = {}, counts = {}, requests = [];
  const form = { elements: { deployment, personal }, querySelector: () => save, reset() {}, checkValidity: () => true };
  const panel = { querySelector: selector => ({ form, '[role=status]': status, '[data-plan-analysis-counts]': counts })[selector] };
  const previous = { deployment_cap: 12, actor_cap: 3, deployment_reserved: '4', actor_reserved: '2' };
  const db = { rpc(name, settings) {
    if (name === 'sbuild_get_plan_analysis_caps') return Promise.resolve({data:[previous]});
    return new Promise(resolve => requests.push({settings,resolve}));
  } };
  const turn = () => new Promise(resolve => setImmediate(resolve));
  mountPlanAnalysisCaps(db,panel,()=>'owner').sync();
  panel.open = true;
  panel.ontoggle();
  await turn();
  const knownCounts = counts.textContent;
  deployment.value = personal.value = '1';
  form.onsubmit({preventDefault() {}});
  requests[0].resolve({data:[{deployment_cap:1,actor_cap:1,deployment_reserved:'1',actor_reserved:'2'}]});
  await turn();
  assert.match(status.textContent,/Не вдалося підтвердити/);
  assert.equal(counts.textContent,knownCounts);
  assert.deepEqual([deployment.value,personal.value,save.disabled],['1','1',false]);
  form.onsubmit({preventDefault() {}});
  assert.deepEqual(requests[1].settings,requests[0].settings);
  requests[1].resolve({data:[{...previous,deployment_cap:1,actor_cap:1}]});
  await turn();
  assert.equal(status.textContent,'Ліміти збережено.');
});

test('analysis limits repaint live confirmation and errors without submitting or changing input', async () => {
  function node() {
    const attrs = new Map();
    return { textContent:'', getAttribute:key=>attrs.get(key), setAttribute:(key,value)=>attrs.set(key,value),
      removeAttribute:key=>attrs.delete(key) };
  }
  const status=node(), counts=node(), save={};
  const ownerDocument={ documentElement:{}, addEventListener() {},
    querySelectorAll(selector) { return selector==='[data-i18n]' ? [status,counts].filter(n=>n.getAttribute('data-i18n')) : []; } };
  const language=mountAppLanguage({document:ownerDocument,storage:null});
  const fields={deployment:{valueAsNumber:0},personal:{valueAsNumber:1}};
  const form={elements:fields,querySelector:()=>save,reset(){},checkValidity:()=>true};
  const panel={ownerDocument,querySelector:key=>({form,'[role=status]':status,'[data-plan-analysis-counts]':counts})[key]};
  const row={deployment_cap:0,actor_cap:1,deployment_reserved:'4',actor_reserved:'2'};
  let calls=0, complete;
  mountPlanAnalysisCaps({rpc(name){
    calls++;
    if (name==='sbuild_get_plan_analysis_caps') return Promise.resolve({data:[row]});
    return new Promise(resolve=>{complete=resolve});
  }},panel,()=> 'owner').sync();
  panel.open=true;
  panel.ontoggle();
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  await tick();
  language.setLanguage('en');
  assert.equal(counts.textContent,'Reserved calls in the last 24 hours: 4 total, 2 for your account. New calls are paused.');
  form.onsubmit({preventDefault(){}});
  assert.equal(status.textContent,'Saving limits…');
  complete({data:[{...row,deployment_reserved:'1'}]});
  await tick();
  language.setLanguage('ru');
  assert.equal(status.textContent,'Не удалось подтвердить лимиты анализа.');
  assert.match(counts.textContent,/4 всего, 2/);
  assert.deepEqual([fields.deployment.value,fields.personal.value,calls],['0','1',2]);
  form.onsubmit({preventDefault(){}});
  complete({data:[row]});
  await tick();
  language.setLanguage('uk');
  assert.equal(status.textContent,'Ліміти збережено.');
  assert.deepEqual([fields.deployment.value,fields.personal.value,calls],['0','1',3]);
});
