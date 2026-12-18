import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('re-reading the same PDF withdraws the previous classification offer before extraction', async () => {
  const source = await readFile(new URL('../modules/pdf-estimate-ui.js', import.meta.url), 'utf8');
  const start = source.indexOf('export function mountPlanClassification');
  const end = source.indexOf('export function mountProjectEstimateImports', start);
  const readStart = source.indexOf('analyse.disabled = true;');
  const readEnd = source.indexOf("showUnappliedPdfStatus('readingPdf');", readStart);
  assert.ok(start >= 0 && end > start && readStart >= 0 && readEnd > readStart);
  const listeners = new Map();
  const pdfInput = {
    addEventListener(type, callback) { listeners.set(type, callback); },
    dispatchEvent(event) { listeners.get(event.type)?.(); }
  };
  function element() {
    return { children: [], dataset: {}, value: '', checked: false, disabled: false,
      addEventListener() {}, replaceChildren() { this.children = []; }, append(...values) { this.children.push(...values); } };
  }
  const lines = element(), result = element(), submit = element(), form = element();
  form.elements = { project: element(), consent: element() };
  form.querySelector = () => submit;
  const panel = { querySelector(selector) { return selector === 'form' ? form : selector.includes('lines') ? lines : result; } };
  const document = { getElementById: () => panel, createElement: element };
  const mount = new Function('document', 'pdfInput', 'rows', 'sourceReferences',
    source.slice(start,end).replace('export function','function') +
    '\nmountPlanClassification(() => assertUnreachable()); function assertUnreachable() { throw Error("Unexpected AI invocation"); }');
  mount(document,pdfInput,[{page:1,source:'Synthetic previous row'}],[]);
  pdfInput.dispatchEvent(new Event('sbuild:pdf-read'));
  assert.equal(lines.children.length,1);
  form.elements.consent.checked = true;
  result.textContent = 'Previous classification';
  new Function('analyse','pdfInput', source.slice(readStart,readEnd))({},pdfInput);
  assert.equal(lines.children.length,0);
  assert.equal(result.textContent,'');
  assert.equal(form.elements.consent.checked,false);
  assert.equal(submit.disabled,true);
});
