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
