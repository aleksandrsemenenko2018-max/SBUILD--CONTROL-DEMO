import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReviewedEstimate, estimateCandidates } from '../modules/pdf-estimate.js';

test('a reviewed drawing perimeter cites its sum formula, not a rectangle area multiplication', () => {
  const result = estimateCandidates([
    {page: 4, lines: ['Назва | Вимір | Довжина, м | Ширина, м', 'Плінтус | Периметр прямокутника | 5 | 3']},
    {page: 5, lines: ['Item | Measure | Length, m | Width, m', 'Skirting | Rectangle perimeter | 5 | 3']},
  ]);
  assert.deepEqual(result.references, []);
  assert.deepEqual(result.candidates.map(({page, quantity, unit}) => [page, quantity, unit]), [
    [4, 16, 'м'], [5, 16, 'м'],
  ]);
  assert.match(result.candidates[0].source, /Плінтус \| Периметр прямокутника \| 5 \| 3$/u);
  const rows = buildReviewedEstimate(result.candidates.map(row => ({...row, approved: true})), 'customer');
  assert.deepEqual(rows.map(row => row.basis), [
    'Розрахунок за розмірами PDF: 2 × (5 м + 3 м)',
    'Розрахунок за розмірами PDF: 2 × (5 m + 3 m)',
  ]);
});
