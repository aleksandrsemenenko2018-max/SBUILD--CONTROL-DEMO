import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manufacturerDocumentationForQuery } from '../modules/manufacturer-documentation-directory.js';

test('unknown model can be searched on one named official catalogue without sharing the app query',()=>{
  const found=manufacturerDocumentationForQuery('КНАУФ: Невідома модель QA');
  assert.equal(found.name,'Knauf');
  assert.equal(new URL(found.url).hostname,'knauf.com');
  assert.doesNotMatch(found.url,/model|QA|Невідома/u);
  assert.equal(new URL(manufacturerDocumentationForQuery('СІ́КА запит').url).hostname,'ukr.sika.com');
  assert.equal(new URL(manufacturerDocumentationForQuery('Мапей невідома модель').url).hostname,'www.mapei.com');
  assert.equal(new URL(manufacturerDocumentationForQuery('Бауміт невідома модель').url).hostname,'baumit.ua');
  assert.equal(manufacturerDocumentationForQuery('Mapei або Baumit'),null);
  assert.equal(manufacturerDocumentationForQuery('Knauf або Sika'),null);
  assert.equal(manufacturerDocumentationForQuery('https://www.ceresit.ua'),null);
  assert.equal(manufacturerDocumentationForQuery('Невідомий бренд'),null);
});

test('official fallback covers the indexed product brands and preserves compound manufacturer scope', () => {
  const cases = [
    ['Knauf Insulation внутрішня-позиція-QA', 'Knauf Insulation', 'knauf.com', '/uk-UA/tools/download-center'],
    ['JUTAFOL внутрішня-позиція-QA', 'JUTA', 'eshop.juta.cz', '/produkty'],
    ['Снєжка внутрішня-позиція-QA', 'Śnieżka', 'www.sniezka.ua', '/vyroby'],
    ['Caparol внутрішня-позиція-QA', 'Caparol', 'www.caparol.ua', '/produkti'],
    ['Farbex внутрішня-позиція-QA', 'Farbex', 'farbex.ua', '/catalog-products/'],
  ];
  for (const [query, name, hostname, pathname] of cases) {
    const result = manufacturerDocumentationForQuery(query);
    assert.equal(result?.name, name);
    const url = new URL(result.url);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.hostname, hostname);
    assert.equal(url.pathname, pathname);
    assert.doesNotMatch(result.url, /QA|[?&](?:q|search)=/i);
    if (name === 'Knauf Insulation') assert.equal(url.searchParams.get('division[0]'), 'Knauf Insulation');
  }
  assert.equal(manufacturerDocumentationForQuery('Knauf Insulation + Knauf W112'), null);
  assert.equal(manufacturerDocumentationForQuery('JUTA або Caparol'), null);
  assert.equal(manufacturerDocumentationForQuery('Farbextra без точної марки'), null);
});
