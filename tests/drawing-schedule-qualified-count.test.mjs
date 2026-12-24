import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateCandidates } from '../modules/pdf-estimate.js';

test('unsupported explicit drawing count units remain geometry evidence instead of defaulting to one', () => {
  const header = 'Description | Calculation | Length (m) | Width (m)';
  const row = 'Panel assembly | Rectangle area | 2 | 3';
  const uaHeader = 'Назва | Вимір | Довжина, м | Ширина, м';
  const uaRow = 'Панель | Площа прямокутника | 2 | 3';
  const pages = [
    {page:2,lines:[header+' | Qty (sets)',row+' | 4']},
    {page:3,lines:[uaHeader+' | Кількість, компл.',uaRow+' | 4']},
    {page:4,lines:[header+' | Count | Qty (sets)',row+' | 4 | 2']},
    {page:5,lines:[header+' | Qty sets',row+' | 4']},
    {page:6,lines:[header+' | Count (pcs)',row+' | 4']},
    {page:7,lines:[header,row]},
  ];
  const {candidates,references} = estimateCandidates(pages);
  assert.deepEqual(candidates.map(({page,quantity,unit})=>[page,quantity,unit]), [[6,24,'м²'],[7,6,'м²']]);
  assert.deepEqual(references.map(({page,source,reason})=>[page,source,reason]),
    pages.slice(0,4).flatMap(({page,lines})=>lines.map(source=>[page,source,'geometry'])));
  assert.match(candidates[0].basis.description, /кількість 4/u);
  assert.doesNotMatch(candidates[1].basis.description, /кількість/u);
});
