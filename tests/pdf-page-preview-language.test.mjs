import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import { localizedUi, mountAppLanguage } from '../modules/app-language.js';

const source = readFileSync(new URL('../modules/pdf-page-preview.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replace('export function bindPdfPagePreview', 'function bindPdfPagePreview');

test('project PDF page size validation follows the live UI language without opening a file', async () => {
  const attrs = new Map();
  const status = {
    setAttribute: (name, value) => attrs.set(name, value),
    getAttribute: (name) => attrs.get(name),
    removeAttribute: (name) => attrs.delete(name)
  };
  const document = {
    documentElement: {}, addEventListener() {},
    querySelectorAll: (selector) => selector === '[data-i18n]' && attrs.has('data-i18n') ? [status] : []
  };
  status.ownerDocument = document;
  const control = () => ({
    ownerDocument: document, setAttribute() {}, removeAttribute() {},
    addEventListener(event, listener) { this[event] = listener; }
  });
  const button = control();
  const number = Object.assign(control(), {valueAsNumber: 1});
  let file;
  let reads = 0;
  const language = mountAppLanguage({document});
  language.setLanguage('en');
  const bind = runInNewContext(source + '\nbindPdfPagePreview', { localizedUi,
    pdfPreviewBlob: async () => { reads++; throw new Error('synthetic parser diagnostic'); } });
  bind({ input: control(), number, button, status, output: {replaceChildren() {}}, getFile: () => file });
  await button.click();
  assert.equal(status.textContent, 'Choose a PDF file up to 20 MB.');
  language.setLanguage('ru');
  assert.equal(status.textContent, 'Выберите PDF до 20 МБ.');
  language.setLanguage('uk');
  assert.equal(status.textContent, 'Оберіть PDF до 20 МБ.');
  file = {size: 20 * 1024 * 1024 + 1};
  await button.click();
  assert.equal(status.textContent, 'Оберіть PDF до 20 МБ.');
  assert.equal(reads, 0);
  file.size--;
  await button.click();
  assert.equal(reads, 1);
  assert.equal(status.textContent, 'synthetic parser diagnostic');
  assert.equal(button.disabled, false);
});
