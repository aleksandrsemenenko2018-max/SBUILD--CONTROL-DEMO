import {test} from 'node:test';
import assert from 'node:assert/strict';
import {companySettings,businessDate} from '../modules/company-settings.js';
test('company defaults and independent business dates',()=>{
 assert.equal(companySettings().currency,'UAH');
 assert.equal(companySettings({country:'JP',locale:'ja-JP',currency:'JPY',timeZone:'Asia/Tokyo'}).currency,'JPY');
 assert.equal(businessDate('2026-11-29T23:30:00Z',{}),'2026-11-30');
 assert.equal(businessDate('2026-11-29T23:30:00Z',{timeZone:'America/New_York'}),'2026-11-29');
 assert.throws(()=>companySettings({timeZone:'Invalid/Zone'}));
 assert.throws(()=>companySettings({currency:'ZZZ'}));
 assert.throws(()=>companySettings({locale:'!'}));
});

test('reject unassigned country codes',()=>{for(const country of ['ZZ','XX','UK','ua','',null]) assert.throws(()=>companySettings({country}));});
