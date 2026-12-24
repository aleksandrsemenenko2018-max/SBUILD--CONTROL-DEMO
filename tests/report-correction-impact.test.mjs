import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explainQuantityImpact } from '../modules/report-correction-impact.js';
test('the review distinguishes an exact publication link from same-week signs without claiming earnings changed',()=>{
 const flags={report_week:'2026-12-14',publication_start:'2026-12-14',publication_end:'2026-12-20',same_week_snapshot:true,same_week_payout:true};
 const result=explainQuantityImpact(flags);
 assert.match(result[0],/є частиною клієнтської публікації/u);
 assert.match(result[1],/перевірити окремо/u);
 assert.match(result[2],/не підтверджує/u);
 assert.match(result[3],/не змінює/u);
 assert.match(explainQuantityImpact({...flags,publication_start:null,publication_end:null,same_week_payout:false})[0],/Точного зв’язку/u);
 assert.equal(explainQuantityImpact({...flags,publication_end:null}),null);
 assert.equal(explainQuantityImpact({...flags,same_week_payout:true,publication_start:'today'}),null);
});
