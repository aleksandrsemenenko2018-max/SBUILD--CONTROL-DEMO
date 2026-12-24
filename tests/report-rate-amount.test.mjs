import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as finance from '../modules/estimate-finance.js';

test('both report-review amounts use the canonical half-cent rounding', () => {
 const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
 const summary=app.split('\n').find(line=>line.includes('t.textContent=r.work_date'));
 assert.match(summary,/reportRateAmount\(r\.quantity,r\.worker_rate\)/u);
 assert.match(summary,/reportRateAmount\(r\.quantity,clientRates.get\(r\.id\)\)/u);
 assert.equal(finance.reportRateAmount('0.5','2.01'),'1.01 грн');
 assert.equal(finance.reportRateAmount('0.5','0'),'0.00 грн');
 assert.match(summary,/if\(r\.worker_rate!=null\)\{[^}]*reportRateAmount\(r\.quantity,r\.worker_rate\)/u);
 assert.match(summary,/if\(ownerAccess\(\)&&clientRates\.get\(r\.id\)!=null\)\{[^}]*reportRateAmount\(r\.quantity,clientRates\.get\(r\.id\)\)/u);
 assert.equal(finance.reportRateAmount('0.5','no amount'),'NaN грн');
});
