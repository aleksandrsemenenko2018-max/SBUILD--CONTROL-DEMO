import assert from 'node:assert/strict';
import test from 'node:test';
import { clientFinancialBalanceRows } from '../modules/client-report-financial-balance.js';
import { buildClientReport, clientReportCsv, clientReportXlsxRows } from '../modules/client-report.js';

test('exports the frozen ledger balance without adding the report total a second time', () => {
  const period = { start: '2026-11-27', end: '2026-11-30' };
  const report = buildClientReport('Об’єкт', period, [], [], [
    { date: period.start, kind: 'other', description: 'Погоджена позиція', subtotal: 10000 }
  ]);
  report.financialBalance = clientFinancialBalanceRows({
    charged_cents: '10000', paid_cents: '7501', advance_cents: '3500', refunded_cents: '200',
    transport_cents: '99999'
  });
  assert.equal(report.financialBalance.at(-1).cents, -801);
  const rows = clientReportXlsxRows(report);
  const frozen = rows.findIndex(row => row[5] === 'Залишок за фінансовим журналом');
  const charge = rows.findIndex(row => String(row[5]).endsWith(' · Погоджена позиція'));
  assert.ok(frozen > 0 && charge > frozen);
  assert.equal(rows.filter(row => row[5] === 'Залишок за фінансовим журналом').length, 1);
  assert.equal(rows[frozen][9], -8.01);
  assert.equal(rows[frozen][8], '');
  assert.equal(rows[charge][8], 100);
  const csv = clientReportCsv(report);
  assert.match(csv, /"Залишок за фінансовим журналом","","","","-8\.01"/);
  assert.doesNotMatch(csv, /99999|transport/);
  assert.equal(report.chargeTotal, 10000);
  assert.throws(() => clientFinancialBalanceRows({ charged_cents: '100' }), /Некоректний/);
});
