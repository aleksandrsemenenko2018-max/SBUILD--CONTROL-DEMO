import assert from 'node:assert/strict';
import { test } from 'node:test';
import { companyLedgerTotals } from '../modules/company-recorded-ledger.js';

test('company ledger totals add exact cents once per project and refuse unknown money formats', () => {
  const row = { project_id: 'A', currency: 'UAH', charged_cents: '9007199254740999',
    paid_cents: '10', advance_cents: '11', refunded_cents: '12', transport_cents: '13' };
  const next = { ...row, project_id: 'B', charged_cents: '7' };
  assert.deepEqual(companyLedgerTotals([row, next]), {
    charged_cents: 9007199254741006n, paid_cents: 20n, advance_cents: 22n,
    refunded_cents: 24n, transport_cents: 26n,
  });
  assert.throws(() => companyLedgerTotals([row, row]), /scope/);
  assert.throws(() => companyLedgerTotals([{ ...row, currency: 'USD' }]), /scope/);
  assert.throws(() => companyLedgerTotals([{ ...row, charged_cents: 9007199254740999 }]), /value/);
});
