import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const start = app.indexOf('e("clientShowForeignPayments").onclick=async()=>{');
const source = app.slice(start, app.indexOf('\nfunction clearClientReport()', start));

test('issued report foreign-currency loading shows localized empty, refusal and reference-only states', async () => {
  const attrs = new Map();
  const status = {
    setAttribute: (key, value) => attrs.set(key, value),
    getAttribute: (key) => attrs.get(key),
    removeAttribute: (key) => attrs.delete(key)
  };
  const document = {
    documentElement: {}, addEventListener() {},
    querySelectorAll: (selector) => selector === '[data-i18n]' && attrs.has('data-i18n') ? [status] : []
  };
  const i18n = mountAppLanguage({document});
  const button = {};
  const clientReport = {issuedProject: 'project', period: {start: '2026-10-01', end: '2026-10-31'}, balance: 12500};
  const foreignAmounts = [{amount: '12.75', currency: 'EUR'}];
  const results = [{data: []}, {error: new Error('not authorized')}, {data: foreignAmounts}];
  const requests = [];
  runInNewContext(source, {
    e: (id) => id === 'clientForeignPaymentStatus' ? status : button,
    i18n, clientReport, clientVersion: 1, user: {id: 'owner'}, clientIsOwner: () => true,
    normalizeForeignReportPayments: (data) => data, renderClientPreview() {},
    sb: {rpc: async (name, args, options) => {
      requests.push([name, args.p_project_id, args.p_start, args.p_end, options.get]);
      return results.shift();
    }}
  });
  i18n.setLanguage('en');
  await button.onclick();
  assert.equal(status.textContent, 'There are no confirmed foreign-currency payments in this period.');
  i18n.setLanguage('ru');
  assert.equal(status.textContent, 'В этом периоде нет подтверждённых валютных платежей.');
  assert.equal(requests.length, 1);
  await button.onclick();
  assert.equal(status.textContent, 'Не удалось подтвердить валютные платежи по этому выданному отчёту.');
  assert.equal(Object.hasOwn(clientReport, 'foreignPayments'), false);
  i18n.setLanguage('uk');
  await button.onclick();
  assert.equal(status.textContent, 'Валютні суми додано довідково, без перерахунку балансу.');
  assert.equal(clientReport.foreignPayments, foreignAmounts);
  assert.equal(clientReport.balance, 12500);
  assert.equal(button.disabled, false);
  assert.deepEqual(requests, Array.from({length: 3}, () => [
    'sbuild_client_report_foreign_payments', 'project', '2026-10-01', '2026-10-31', true
  ]));
});
