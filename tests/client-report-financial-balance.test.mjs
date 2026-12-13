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
  assert.equal(clientReportXlsxRows(report).at(-1)[9], -8.01);
  const csv = clientReportCsv(report);
  assert.match(csv, /"Залишок за фінансовим журналом","","","","-8\.01"/);
  assert.doesNotMatch(csv, /99999|transport/);
  assert.equal(report.chargeTotal, 10000);
  assert.throws(() => clientFinancialBalanceRows({ charged_cents: '100' }), /Некоректний/);
});
