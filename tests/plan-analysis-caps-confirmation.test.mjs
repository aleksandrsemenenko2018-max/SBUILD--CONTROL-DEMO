import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountPlanAnalysisCaps } from '../modules/plan-analysis-caps.js';

test('cost controls do not acknowledge a pause unless the server returns the exact new caps', async () => {
  const save = {};
  const form = {
    elements: { deployment: {}, personal: {} }, checkValidity: () => true,
    querySelector: () => save, reset() {},
  };
  const status = {}, counts = {};
  const panel = { querySelector: key => ({ form, '[role=status]':status, '[data-plan-analysis-counts]':counts })[key] };
  const calls = [];
  const baseline = {deployment_cap:30,actor_cap:3,deployment_reserved:'2',actor_reserved:'1'};
  const db = { async rpc(name, params) {
    calls.push([name,params]);
    const row = calls.length===1 ? {...baseline,actor_reserved:null} :
      calls.length===4 ? {...baseline,actor_cap:0} : baseline;
    return {data:[row]};
  } };
  const controls = mountPlanAnalysisCaps(db,panel,()=> 'synthetic-owner');
  controls.sync();
  panel.open = true;
  panel.ontoggle();
  await Promise.resolve();
  assert.equal(form.hidden,true);
  assert.match(status.textContent,/Не вдалося підтвердити/u);
  panel.ontoggle();
  await Promise.resolve();
  assert.equal(form.hidden,false);
  assert.match(counts.textContent,/2 загалом, 1/u);
  form.elements.deployment.valueAsNumber = 30;
  form.elements.personal.valueAsNumber = 0;
  form.elements.personal.value = '0';
  const event = {preventDefault(){}};
  form.onsubmit(event);
  await Promise.resolve();
  assert.match(status.textContent,/Не вдалося підтвердити/u);
  assert.doesNotMatch(counts.textContent,/призупинено/u);
  assert.equal(form.elements.personal.value,'0');
  form.onsubmit(event);
  await Promise.resolve();
  assert.equal(status.textContent,'Ліміти збережено.');
  assert.match(counts.textContent,/призупинено/u);
  assert.deepEqual(calls.slice(2),[
    ['sbuild_set_plan_analysis_caps',{p_deployment_cap:30,p_actor_cap:0}],
    ['sbuild_set_plan_analysis_caps',{p_deployment_cap:30,p_actor_cap:0}],
  ]);
});
