import test from 'node:test';
import assert from 'node:assert/strict';
import { clientReportXlsxRows, clientReportCsv } from '../modules/client-report.js';
import { normalizeForeignReportPayments } from '../modules/client-report-foreign-payments.js';
test('approved original amounts are displayed precisely and only in the supported original currencies',()=>{
 const receipt={paid_on:'2026-01-01',currency:'USD',original_minor:'1234',booked_uah_cents:'49512',quote_id:'never/display'};
 assert.deepEqual(normalizeForeignReportPayments([receipt]),[{date:'2026-01-01',original:'12.34 USD',booked:'495.12 UAH'}]);
 assert.equal(normalizeForeignReportPayments([{...receipt,currency:'EUR'}])[0].original,'12.34 EUR');
 assert.equal(normalizeForeignReportPayments([{...receipt,currency:'PLN'}])[0].original,'12.34 PLN');
 assert.throws(()=>normalizeForeignReportPayments([{...receipt,currency:'OTHER'}]));
 assert.throws(()=>normalizeForeignReportPayments([{...receipt,original_minor:1234}]));
 assert.throws(()=>normalizeForeignReportPayments([{...receipt,original_minor:'9007199254740992'}]));
});

test('original-currency context is a text note outside UAH balance and subtotal columns',()=>{
 const report={project:'QA',period:{start:'2025-12-29',end:'2026-01-04'},groups:[],financialBalance:[{label:'Підтверджено',cents:49512}],
   foreignPayments:normalizeForeignReportPayments([{paid_on:'2026-01-01',currency:'USD',original_minor:'1234',booked_uah_cents:'49512'}])};
 const rows=clientReportXlsxRows(report);
 assert.equal(rows[1][9],495.12);
 assert.equal(rows[2][8],'');
 assert.equal(rows[2][9],'');
 assert.match(rows[2][5],/12.34 USD.*495.12 UAH/u);
 assert.match(clientReportCsv(report),/12.34 USD.*вже у балансі/u);
});
