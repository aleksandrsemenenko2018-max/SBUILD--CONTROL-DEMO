import assert from 'node:assert/strict';
import test from 'node:test';
import { mountClientReportPayments } from '../modules/client-report-payments.js';

test('a boundary-day payment counts only for its exact issued report scope', async () => {
  const date = '2026-11-29';
  const payment = { payment_id: 'same-date-payment', occurred_on: date, amount_cents: '8500' };
  const issuedA = { actor: 'owner-fixture', p_project_id: 'project-fixture', p_start: '2026-11-23', p_end: date };
  const issuedB = { ...issuedA, p_start: date, p_end: '2026-12-05' };
  const { actor: _actor, ...a } = issuedA;
  const { actor: _other, ...b } = issuedB;
  const queries = [];
  let scope = issuedA;
  let unavailable = false;
  const node = () => ({
    children: [],
    replaceChildren() { this.children = []; },
    append(child) { this.children.push(child); },
    add(child) { this.append(child); },
    get length() { return this.children.length; },
    addEventListener() {},
  });
  const picker = node(), confirmation = node(), status = node(), list = node();
  const form = { elements: { payment: picker, confirm: confirmation }, reset() {} };
  const panel = {
    open: true, ownerDocument: { createElement: node },
    addEventListener(name, callback) { assert.equal(name, 'toggle'); this.toggle = callback; },
    querySelector(selector) { return { form, '[role=status]': status, ul: list }[selector]; },
  };
  const sb = {
    async rpc(name, params, options) {
      assert.equal(name, 'sbuild_client_report_payments');
      assert.deepEqual(options, { get: true });
      queries.push(params);
      if (params.p_start === a.p_start) return { data: [payment] };
      if (unavailable) return { data: null, error: new Error('Synthetic read failure') };
      return { data: [] };
    },
    from(name) {
      assert.equal(name, 'sbuild_project_finance_history');
      return { select() { return this; }, eq() { return this; }, order() { return this; },
        limit() { return Promise.resolve({ data: [{ id: payment.payment_id, occurred_on: date,
          description: 'Recorded candidate', amount_cents: payment.amount_cents }] }); } };
    },
  };
  const previousOption = globalThis.Option;
  globalThis.Option = function Option(text, value) { Object.assign(this, { text, value }); };
  try {
    const controller = mountClientReportPayments({ sb, panel, getScope: () => scope });
    await panel.toggle();
    assert.equal(list.length, 1);
    assert.match(list.children[0].textContent, /^2026-11-29 · 85,00\s+(?:грн|₴)$/u);
    assert.equal(status.textContent, '');
    assert.equal(picker.length, 0);

    controller.reset();
    scope = issuedB;
    panel.open = true;
    await panel.toggle();
    assert.equal(list.length, 0);
    assert.equal(status.textContent, 'До звіту ще не прив’язано оплат.');
    assert.equal(picker.children[0].value, payment.payment_id);

    unavailable = true;
    await panel.toggle();
    assert.equal(list.length, 0);
    assert.equal(picker.length, 0);
    assert.equal(status.textContent, 'Оплати виданого звіту недоступні.');
    assert.deepEqual(queries, [a, b, b]);
  } finally {
    globalThis.Option = previousOption;
  }
});
