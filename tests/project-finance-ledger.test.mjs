import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ledgerTotals, parseLedgerAmount } from '../modules/project-finance-ledger.js';
import { translateAppText } from '../modules/app-language.js';

test('parses exact hryvnia and kopiyka input without floating point rounding', () => {
  assert.equal(parseLedgerAmount('100,23'), 10023);
  assert.equal(parseLedgerAmount(' 0.01 '), 1);
  assert.equal(parseLedgerAmount('100.2'), 10020);
  assert.equal(parseLedgerAmount('1000000000000'), 100000000000000);
  for (const value of ['0', '-5', '5.211', '1e8', '5.', '1000000000000.01']) {
    assert.throws(() => parseLedgerAmount(value), /сума|суму/i, value);
  }
});

test('applies advances once, accounts for refunds and keeps transport separate from receivables', () => {
  assert.deepEqual(ledgerTotals({
    charged_cents: '10000', paid_cents: '500', advance_cents: '2000',
    refunded_cents: '100', transport_cents: '250'
  }), {
    charges: 10000n, payments: 500n, advances: 2000n, refunds: 100n,
    transport: 250n, balance: 7600n
  });
  assert.equal(ledgerTotals({ advance_cents: '3000' }).balance, -3000n);
  assert.equal(ledgerTotals({ charged_cents: '90071992547409930', paid_cents: '1' }).balance, 90071992547409929n);
});


test('a whitespace-only ledger description is focused for keyboard correction without losing the draft', () => {
  const source = readFileSync(new URL('../modules/project-finance-ledger.js', import.meta.url), 'utf8')
    .match(/^  form\.onsubmit = event => \{.*?^  \};/ms)?.[0];
  assert.ok(source);
  const draft = { kind: 'customer_charge', amount: '12.50', occurredOn: '2026-11-23', description: '  ' };
  let focused = 'submit', writes = 0, prevented = false;
  const status = {};
  const fields = { elements: { description: { focus() { focused = 'description'; } } } };
  const FormData = class { get(key) { return draft[key]; } };
  new Function('form', 'fieldset', 'FormData', 'kindLabels', 'status', 'plain', 'local', 'translateAppText', 'save', source)(
    fields, { disabled: false }, FormData, new Map([['customer_charge', true]]), status,
    (node, message) => { node.textContent = message; },
    (node, key) => { node.textContent = translateAppText('uk', 'ledgerEntry.' + key); }, translateAppText, () => { writes++; });
  fields.onsubmit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(status.textContent, 'Додайте опис операції.');
  assert.equal(focused, 'description');
  assert.equal(writes, 0);
  assert.deepEqual(draft, { kind: 'customer_charge', amount: '12.50', occurredOn: '2026-11-23', description: '  ' });
});
