import {test} from 'node:test';
import assert from 'node:assert/strict';
import {currencyBalances,reportingTotal} from '../modules/currency-reporting.js';
test('separate balances and historical FX',()=>{
 const rows=[{currency:'USD',minor:100n,rate:'40',rateDate:'2026-11-29',rateSource:'manual'},{currency:'UAH',minor:200n},{currency:'USD',minor:-50n,rate:'42',rateDate:'2026-11-29',rateSource:'manual'}];
 assert.equal(currencyBalances(rows)[0].minor,50n);
 assert.equal(currencyBalances(rows)[1].minor,200n);
 assert.equal(reportingTotal(rows,'UAH').minor,2100n);
 assert.throws(()=>reportingTotal([{currency:'USD',minor:100n,rate:'40'}],'UAH'));
});
