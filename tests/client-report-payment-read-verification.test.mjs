import assert from 'node:assert/strict';
import test from 'node:test';
import { mountClientReportPayments } from '../modules/client-report-payments.js';

test('a missing payment read payload never confirms that an issued report has no links', async () => {
  const scope = { actor: 'owner-fixture', p_project_id: 'project-fixture', p_start: '2026-11-23', p_end: '2026-11-29' };
  let attributedData = null;
  let paymentData = [{ id: 'candidate-payment', occurred_on: '2026-11-29', description: 'Recorded candidate', amount_cents: '8500' }];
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
      const { actor, ...filters } = scope;
      assert.deepEqual(params, filters);
      return { data: attributedData };
    },
    from(name) {
      assert.equal(name, 'sbuild_project_finance_history');
      return { select() { return this; }, eq() { return this; }, order() { return this; },
        limit() { return Promise.resolve({ data: paymentData }); } };
    },
  };
  const previousOption = globalThis.Option;
  globalThis.Option = function Option(text, value) { Object.assign(this, { text, value }); };
  try {
    mountClientReportPayments({ sb, panel, getScope: () => scope });
    await panel.toggle();
    assert.equal(status.textContent, 'Оплати виданого звіту недоступні.');
    assert.equal(form.hidden, true);
    assert.equal(picker.length, 0);

    attributedData = [];
    await panel.toggle();
    assert.equal(status.textContent, 'До звіту ще не прив’язано оплат.');
    assert.equal(form.hidden, false);
    assert.equal(picker.children[0].value, 'candidate-payment');

    paymentData = null;
    await panel.toggle();
    assert.equal(status.textContent, 'Оплати виданого звіту недоступні.');
    assert.equal(form.hidden, true);
    assert.equal(picker.length, 0);
    assert.equal(list.length, 0);
  } finally {
    globalThis.Option = previousOption;
  }
});
