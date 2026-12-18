import assert from 'node:assert/strict';
import test from 'node:test';
import { mountServiceVisitRates } from '../modules/service-visit-rates.js';

test('completed visit preparation rejects a success envelope without its exact visit ID', async () => {
  const fixture = fixturePanel();
  const original = { currency: 'UAH', worker_minor: '26000', client_minor: '44000' };
  let result = { data: null };
  let prepared = false;
  const db = {
    from(table) {
      const rows = {
        sbuild_service_rate_versions: [],
        sbuild_service_visits: [{ id: 'visit-a', status: 'completed', scheduled_on: '2026-12-18', title: 'Fixture' }],
        sbuild_service_visit_quotes: [{ id: 'quote-a', revision: 1, ...original }],
        sbuild_service_visit_quote_acceptances: [{ quote_id: 'quote-a' }],
        sbuild_service_visit_recognition: prepared ? [{ quote_id: 'quote-a', ...original }] : [],
      };
      const response = { data: rows[table] };
      return { select() { return this; }, eq() { return this; }, order() { return this; },
        then(resolve, reject) { return Promise.resolve(response).then(resolve, reject); } };
    },
    async rpc(name, params) {
      assert.equal(name, 'sbuild_prepare_service_visit_recognition');
      assert.deepEqual(params, { p_visit_id: 'visit-a' });
      prepared = result.data === 'visit-a';
      return result;
    }
  };
  const previousDocument = globalThis.document;
  const previousOption = globalThis.Option;
  globalThis.document = fixture.panel.ownerDocument;
  globalThis.Option = function Option(text, value) { Object.assign(this, { text, value }); };
  try {
    const controller = mountServiceVisitRates({ sb: db, panel: fixture.panel });
    await controller.setScope({ actor: 'owner', projectId: 'project-a', enabled: true, profile: { active: true, role: 'owner' } });
    fixture.panel.open = true;
    await controller.refresh();
    fixture.visit.value = 'visit-a';
    await controller.refresh();
    const settle = () => new Promise(resolve => setImmediate(resolve));
    fixture.recognition.children[0].onclick();
    await settle();
    assert.match(fixture.status.textContent, /^Зміни не підтверджено/u);
    assert.equal(fixture.recognition.children[0].textContent, 'Підготувати суми до обліку');

    result = { data: 'visit-other' };
    fixture.recognition.children[0].onclick();
    await settle();
    assert.match(fixture.status.textContent, /^Зміни не підтверджено/u);

    result = { data: 'visit-a' };
    fixture.recognition.children[0].onclick();
    await settle();
    assert.equal(fixture.status.textContent, 'Суми підготовлено до обліку.');
    assert.match(fixture.recognition.children[0].textContent, /260,00 UAH.*440,00 UAH/u);
  } finally {
    globalThis.document = previousDocument;
    globalThis.Option = previousOption;
  }
});

function fixturePanel() {
  const node = () => ({ children: [], value: '', textContent: '',
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; this.value = children[0]?.value ?? ''; },
    addEventListener() {},
  });
  const fields = node();
  const rate = { elements: { currency: node() }, reset() {}, querySelector: () => fields };
  const quote = { elements: { rate: node() }, reset() {} };
  const visit = node(), recognition = node(), status = node();
  const nodes = {
    '[data-service-rate-form]':rate, '[data-service-quote-form]':quote,
    '[name="visit"]':visit, '[data-service-quotes]':node(), '[data-service-recognition]':recognition,
    '[data-service-uah-guide]':node(), '[role="status"]':status,
  };
  const panel = { ownerDocument: { createElement: node }, open: false, querySelector: query => nodes[query], addEventListener() {} };
  return { panel, visit, recognition, status };
}
