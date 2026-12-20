import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReviewedEstimate, estimateRows } from '../modules/pdf-estimate.js';
import { buildEstimatePresentation } from '../modules/estimate-presentation.js';

test('customer estimate rounds each half-cent line before totaling and keeps zero distinct from missing', () => {
  const item = (label,customerRate) => ({ label, unit:'м²', quantity:'0.5', kind:'work', approved:true,
    roomLabel:'Synthetic room', roomSource:'Synthetic source', workerRate:'88.00', customerRate });
  const rows = buildReviewedEstimate([
    item('First','2.01'),item('Second','2.01'),item('Explicit zero','0'),item('Unpriced',''),
  ],'customer');
  assert.deepEqual(rows.map(row=>row.amount),[1.01,1.01,0,null]);
  const print = buildEstimatePresentation(rows,'uk');
  assert.deepEqual(print.recap.rows,[['Роботи',2.02,1],['Усього оцінених позицій',2.02,1]]);
  assert.deepEqual(print.details[0].rows.map(row=>row.slice(4)),[[2.01,1.01],[2.01,1.01],[0,0],['','']]);
  assert.deepEqual(estimateRows(rows).slice(1).map(row=>row[4]),[1.01,1.01,0,null]);
});
