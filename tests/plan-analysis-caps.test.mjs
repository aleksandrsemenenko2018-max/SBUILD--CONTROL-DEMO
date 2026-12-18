import assert from 'node:assert/strict';
import test from 'node:test';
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
