import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mountClientReportPayments } from '../modules/client-report-payments.js';

test('confirmed same-project reversal refreshes open report payments and discards an older read', async () => {
  const source = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
  const wiring = source.split('\n').find(line => line.startsWith('const ledger=mountProjectLedger('));
  const listener = source.split('\n').find(line => line.startsWith('e("clientReportPayments").addEventListener('));
  const scope = { actor:'owner', p_project_id:'A', p_start:'2026-11-23', p_end:'2026-11-29' };
  const payment = { payment_id:'payment-a', occurred_on:'2026-11-29', amount_cents:'8500' };
  const { actor, ...filters } = scope;
  const reads = [], acknowledgments = [];
  const node = () => ({ children: [],
    replaceChildren() { this.children = []; },
    append(item) { this.children.push(item); }, addEventListener() {},
    get length() { return this.children.length; },
  });
  const form = { elements: { payment: node(), confirm: node() }, reset() {} };
  const list = node(), status = node(), events = new Map();
  const panel = {
    open: true, ownerDocument: { createElement: node },
    querySelector(selector) { return { form, ul:list, '[role=status]':status }[selector]; },
    addEventListener(name, callback) { events.set(name, callback); },
    dispatchEvent(event) { events.get(event.type)?.(event); },
  };
  const sb = {
    rpc(name, params, options) {
      assert.equal(name, 'sbuild_client_report_payments');
      assert.deepEqual(params, filters);
      assert.deepEqual(options, { get:true });
      if (!reads.length) { reads.push(null); return Promise.resolve({ data:[payment] }); }
      return new Promise(resolve => reads.push(resolve));
    },
    from(name) {
      assert.equal(name, 'sbuild_project_finance_history');
      return { select() { return this; }, eq() { return this; }, order() { return this; },
        limit() { return Promise.resolve({ data:[] }); } };
    },
  };
  const reportPayments = mountClientReportPayments({ sb, panel, getScope: () => scope });
  const e = id => id === 'clientReportPayments' ? panel : { value:'A' };
  if (listener) Function('e','reportPayments',listener)(e,reportPayments);
  const confirmed = Function('mountProjectLedger','sb','user','profile','e','companyRecordedLedger','CustomEvent',
    wiring+'\nreturn ledger;')((db, hasOwner, getProject, onConfirmedEntry) => onConfirmedEntry,
    sb, { id:actor }, { active:true, role:'owner' }, e,
    { invalidate: entry => acknowledgments.push(entry) },
    function CustomEvent(type, { detail }) { Object.assign(this,{ type,detail }); });
  await events.get('toggle')();
  assert.match(list.children[0].textContent,/85,00/u);

  confirmed({ kind:'reversal', projectId:'B' });
  confirmed({ kind:'customer_payment', projectId:'A' });
  assert.equal(reads.length,1);
  assert.equal(list.length,1);

  const older = events.get('toggle')();
  confirmed({ kind:'reversal', projectId:'A' });
  assert.equal(reads.length,3);
  assert.equal(list.length,0);
  assert.equal(form.hidden,true);
  assert.equal(status.textContent,'Оновлюємо оплати після сторно…');

  reads[2]({ data:[] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(status.textContent,'До звіту ще не прив’язано оплат.');
  reads[1]({ data:[payment] });
  await older;
  assert.equal(list.length,0);
  assert.equal(status.textContent,'До звіту ще не прив’язано оплат.');
  assert.equal(acknowledgments.length,3);
  panel.open = false;
  confirmed({ kind:'reversal', projectId:'A' });
  assert.equal(reads.length,3);
});
