import assert from 'node:assert/strict';
import test from 'node:test';
import { projectCashFlow, summarizeCashFlow } from '../modules/estimate-finance.js';

test('groups explicitly scheduled cash flows and retains signed balances in exact minor units', () => {
  const rows = projectCashFlow(1000, [
    { date: '2027-01-02', direction: 'inflow', amountCents: 777 },
    { date: '2027-01-01', direction: 'outflow', amountCents: 1202 },
    { date: '2027-01-02', direction: 'outflow', amountCents: 33 },
  ]);
  assert.deepEqual(rows, [
    { date: '2027-01-01', inflow: 0n, outflow: 1202n, balance: -202n },
    { date: '2027-01-02', inflow: 777n, outflow: 33n, balance: 542n },
  ]);
});

test('rejects missing, impossible dates and imprecise amounts', () => {
  const entry = { date: '2027-02-28', direction: 'inflow', amountCents: 100 };
  assert.throws(() => projectCashFlow(0, [{ ...entry, date: '2027-02-29' }]), RangeError);
  assert.throws(() => projectCashFlow(0, [{ ...entry, amountCents: 0.1 }]), RangeError);
  assert.throws(() => projectCashFlow(undefined, []), RangeError);
});

test('a monthly group displays a deficit even when its closing balance recovers', () => {
  const rows = projectCashFlow(100, [
    { date: '2026-12-08', direction: 'outflow', amountCents: 150 },
    { date: '2026-12-31', direction: 'inflow', amountCents: 80 },
    { date: '2027-01-01', direction: 'outflow', amountCents: 10 },
  ]);
  const months = summarizeCashFlow(100, rows, 'month');
  assert.deepEqual(months, [
    { date: '2026-12', inflow: 80n, outflow: 150n, balance: 30n, minimumClosing: -50n },
    { date: '2027-01', inflow: 0n, outflow: 10n, balance: 20n, minimumClosing: 20n },
  ]);
  assert.deepEqual(summarizeCashFlow(100, rows, 'year').map(row => row.date), ['2026', '2027']);
  assert.deepEqual(summarizeCashFlow(100, [], 'day'), []);
});
