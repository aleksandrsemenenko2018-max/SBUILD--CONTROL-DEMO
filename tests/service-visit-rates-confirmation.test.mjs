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
  const visit = node(), recognition = node(), status = node(), history = node();
  const nodes = {
    '[data-service-rate-form]':rate, '[data-service-quote-form]':quote,
    '[name="visit"]':visit, '[data-service-quotes]':history, '[data-service-recognition]':recognition,
    '[data-service-uah-guide]':node(), '[role="status"]':status,
  };
  const panel = { ownerDocument: { createElement: node }, open: false, querySelector: query => nodes[query], addEventListener() {} };
  return { panel, visit, recognition, status, history };
}

test('a pending quote acceptance survives refresh without blocking another visit or a manual retry', async () => {
  const fixture = fixturePanel();
  const visits = ['a','b'].map(id => ({ id, status: 'scheduled', scheduled_on: '2026-12-18', title: id }));
  const calls = [];
  const db = {
    from(table) {
      let rows;
      return {
        select() { return this; },
        eq(_key, id) {
          rows = { sbuild_service_rate_versions: [], sbuild_service_visits: visits,
            sbuild_service_visit_quotes: [{ id: 'quote-' + id, currency: 'UAH', worker_minor: '26000',
              client_minor: '44000', revision: 1 }], sbuild_service_visit_quote_acceptances: [] }[table];
          return this;
        },
        order() { return this; },
        then(resolve, reject) { return Promise.resolve({ data: rows }).then(resolve, reject); },
      };
    },
    rpc(name, params) {
      assert.equal(name, 'sbuild_accept_service_visit_quote');
      return new Promise(resolve => calls.push({ params, resolve }));
    },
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
    fixture.visit.value = 'a';
    await controller.refresh();
    const accept = () => fixture.history.children[0].children[2];
    const settle = () => new Promise(resolve => setImmediate(resolve));
    accept().onclick();
    await controller.refresh();
    const refreshedButton = accept();
    refreshedButton.onclick();
    assert.equal(calls.length, 1);
    assert.equal(refreshedButton.disabled, true);

    fixture.visit.value = 'b';
    await controller.refresh();
    assert.notEqual(accept().disabled, true);
    accept().onclick();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].params, { p_visit_id: 'b', p_quote_id: 'quote-b' });
    calls[1].resolve({ error: new Error('synthetic failure for independent visit') });
    await settle();

    fixture.visit.value = 'a';
    await controller.refresh();
    assert.equal(accept().disabled, true);
    calls[0].resolve({ error: new Error('synthetic failure') });
    await settle();
    assert.equal(accept().disabled, false);
    accept().onclick();
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[2].params, calls[0].params);
    calls[2].resolve({ error: new Error('end synthetic retry') });
    await settle();
  } finally {
    globalThis.document = previousDocument;
    globalThis.Option = previousOption;
  }
});

test('an unverified recognition read must not appear ready to prepare', async () => {
  const fixture = fixturePanel();
  const original = { currency: 'UAH', worker_minor: '26000', client_minor: '44000' };
  let recognitionData = null;
  let writes = 0;
  const db = {
    from(table) {
      const rows = {
        sbuild_service_rate_versions: [],
        sbuild_service_visits: [{ id: 'visit-a', status: 'completed', scheduled_on: '2026-12-18', title: 'Fixture' }],
        sbuild_service_visit_quotes: [{ id: 'quote-a', revision: 1, ...original }],
        sbuild_service_visit_quote_acceptances: [{ quote_id: 'quote-a' }],
        sbuild_service_visit_recognition: recognitionData,
      };
      return { select() { return this; }, eq() { return this; }, order() { return this; },
        then(resolve, reject) { return Promise.resolve({ data: rows[table] }).then(resolve, reject); } };
    },
    async rpc() { writes++; throw new Error('No write expected'); }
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
    assert.equal(fixture.recognition.children.length, 1);
    assert.equal(fixture.recognition.children[0].textContent, 'Підготовка сум для цього виїзду недоступна.');
    assert.equal(fixture.recognition.children[0].onclick, undefined);

    recognitionData = [];
    await controller.refresh();
    assert.equal(fixture.recognition.children[0].textContent, 'Підготувати суми до обліку');
    assert.equal(writes, 0);
  } finally {
    globalThis.document = previousDocument;
    globalThis.Option = previousOption;
  }
});

test('a scheduled quote stays read-only until its acceptance lookup is confirmed', async () => {
  const fixture = fixturePanel();
  const form = fixture.panel.querySelector('[data-service-quote-form]');
  const visit = { id: 'visit-a', status: 'scheduled', scheduled_on: '2026-12-18', title: 'Fixture' };
  const quote = { id: 'quote-a', revision: 1, currency: 'UAH', worker_minor: '26000', client_minor: '44000' };
  let acceptances = null;
  let mutations = 0;
  const db = {
    from(table) {
      const rows = { sbuild_service_rate_versions: [], sbuild_service_visits: [visit],
        sbuild_service_visit_quotes: [quote], sbuild_service_visit_quote_acceptances: acceptances };
      return { select() { return this; }, eq() { return this; }, order() { return this; },
        then(resolve, reject) { return Promise.resolve({ data: rows[table] }).then(resolve, reject); } };
    },
    async rpc() { mutations++; throw Error('Unexpected write'); }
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
    fixture.visit.value = visit.id;
    await controller.refresh();
    assert.equal(form.hidden, true);
    assert.equal(fixture.history.children.length, 0);
    assert.equal(fixture.status.textContent, 'Кошториси виїзду недоступні.');

    acceptances = [];
    await controller.refresh();
    assert.equal(form.hidden, false);
    assert.equal(fixture.history.children[0].children[2].textContent, 'Погодити останній кошторис');

    acceptances = [{ quote_id: quote.id }];
    await controller.refresh();
    assert.equal(form.hidden, true);
    assert.match(fixture.history.children[0].children[0].textContent, /Погоджено$/u);
    assert.equal(fixture.history.children[0].children.length, 1);
    assert.equal(mutations, 0);
  } finally {
    globalThis.document = previousDocument;
    globalThis.Option = previousOption;
  }
});

test('confirmation of a quote does not wipe newer unsent worker and customer amounts', async () => {
  const fixture = fixturePanel();
  const form = fixture.panel.querySelector('[data-service-quote-form]');
  Object.assign(form.elements, { worker:{ value:'' },client:{ value:'' },note:{ value:'' } });
  form.reset = () => { for (const field of Object.values(form.elements)) field.value = ''; };
  const button = {};
  form.querySelector = () => button;
  let resolveAck, quotes = [];
  const requests = [];
  const baseRate = { id:'rate-a', version:1, currency:'UAH', worker_minor:'26000',client_minor:'44000' };
  const db = {
    from(table) {
      const rows = { sbuild_service_rate_versions:[baseRate],
        sbuild_service_visits:[{ id:'visit-a', status:'scheduled', scheduled_on:'2026-12-18',title:'Fixture' }],
        sbuild_service_visit_quotes:quotes,sbuild_service_visit_quote_acceptances:[] };
      return { select() { return this; },eq() { return this; },order() { return this; },
        then(resolve,reject) { return Promise.resolve({ data:rows[table] }).then(resolve,reject); } };
    },
    rpc(name, params) {
      assert.equal(name,'sbuild_quote_service_visit');
      requests.push(params);
      return new Promise(resolve => { resolveAck = resolve; });
    },
  };
  const beforeDocument = globalThis.document, beforeOption = globalThis.Option;
  globalThis.document = fixture.panel.ownerDocument;
  globalThis.Option = function Option(text,value) { Object.assign(this,{text,value}); };
  try {
    const controller = mountServiceVisitRates({ sb:db,panel:fixture.panel });
    await controller.setScope({ actor:'owner',projectId:'project-a',enabled:true,profile:{ active:true,role:'owner' } });
    fixture.panel.open = true;
    await controller.refresh();
    fixture.visit.value = 'visit-a';
    await controller.refresh();
    const values = form.elements;
    values.rate.value = 'rate-a';
    values.worker.value = '261.00';
    values.client.value = '442.00';
    values.note.value = 'First version';
    form.onsubmit({ preventDefault() {} });
    assert.equal(requests.length,1);
    assert.equal(requests[0].p_worker_minor,'26100');
    assert.equal(requests[0].p_client_minor,'44200');
    values.worker.value = '277.00';
    values.client.value = '450.00';
    values.note.value = 'Unsaved correction';
    quotes = [{ id:requests[0].p_quote_id,revision:1,currency:'UAH',worker_minor:'26100',client_minor:'44200' }];
    resolveAck({ data:requests[0].p_quote_id });
    await new Promise(resolve => setImmediate(resolve));
    assert.match(fixture.history.children[0].children[0].textContent,/Працівник 261,00 UAH.*Клієнт 442,00 UAH/u);
    assert.deepEqual([values.rate.value,values.worker.value,values.client.value,values.note.value],
      ['rate-a','277.00','450.00','Unsaved correction']);
    assert.equal(requests.length,1);
  } finally {
    globalThis.document = beforeDocument;
    globalThis.Option = beforeOption;
  }
});
