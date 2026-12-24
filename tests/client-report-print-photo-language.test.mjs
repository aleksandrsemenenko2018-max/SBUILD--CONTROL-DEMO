import assert from 'node:assert/strict';
import test from 'node:test';
import { renderClientReport } from '../modules/client-report.js';

test('selected work-photo captions and alt use the pinned print locale; untagged captions stay intact', () => {
  const make = tag => ({tag, children: [], append(...nodes) { this.children.push(...nodes); }});
  const doc = {createElement: make, createDocumentFragment: () => make('root')};
  const report = {project: 'p', period: {start: '2026-12-01', end: '2026-12-07'},
    groups: [['z', [{id: 1, subtotal: 0}]]], knownTotal: 0};
  const originals = [
    {src: 'blob:1', stage: 'before', caption: 'До початку'},
    {src: 'blob:2', stage: 'hidden_recheck', caption: 'Повторна перевірка перед закриттям'},
    {src: 'blob:3', stage: 'unknown', caption: 'Original'},
    {src: 'blob:4', caption: 'До початку'}
  ];
  const photos = new Map([[1, originals]]);
  for (const [locale, captions] of [
    ['en', ['Before work', 'Recheck before closure']],
    ['ru', ['До начала', 'Повторная проверка перед закрытием']],
    [undefined, ['До початку', 'Повторна перевірка перед закриттям']]
  ]) {
    const fragment = renderClientReport(doc, report, photos, [], locale);
    const figures = fragment.children.find(node => node.tag === 'section').children[1].children.filter(node => node.tag === 'figure');
    assert.deepEqual(figures.map(({children: [image, caption]}) => [image.src, image.alt, caption.textContent]),
      [...captions, 'Original', 'До початку'].map((caption, i) => [originals[i].src, caption, caption]));
  }
});
