import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { strict as assert } from 'node:assert';
import test from 'node:test';

const source = readFileSync(new URL('../modules/pdf-page-preview.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replace('export function bindPdfPagePreview', 'function bindPdfPagePreview');

test('a focused Open page control survives successful preview without duplicate render or stealing focus', async () => {
  let release;
  const ready = new Promise((resolve) => { release = resolve; });
  const requested = [];
  const rendered = [];
  const focusElsewhere = {};
  const document = { createElement: () => ({
    style: {}, setAttribute() {}, getContext() {}, append() {}
  }) };
  const control = () => ({
    ownerDocument: document,
    attributes: new Map(),
    addEventListener(event, listener) { this[event] = listener; },
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); },
    set disabled(value) {
      if (value && document.activeElement === this) document.activeElement = null;
    }
  });
  const input = control();
  const number = Object.assign(control(), { valueAsNumber: 2 });
  const button = control();
  const output = { replaceChildren() {} };
  const status = {ownerDocument: document};
  const bind = runInNewContext(source + '\nbindPdfPagePreview', {
    document,
    localizedUi: () => ({text() {}, plain() {}, clear() {}}),
    getAppLanguage: () => null,
    translateAppText: () => '',
    pdfPreviewBlob: async () => ({arrayBuffer: async () => new ArrayBuffer(0)}),
    loadPdfJs: async () => ({
      getDocument() {
        requested.push('load');
        return {
          destroy: async () => {},
          promise: ready.then(() => ({
            numPages: 4,
            async getPage(pageNumber) {
              requested.push(pageNumber);
              return { getViewport: () => ({width: 100, height: 100}),
                render: () => ({promise: Promise.resolve()}) };
            }
          }))
        };
      }
    })
  });
  bind({ input, number, button, output, status, getFile: () => ({size: 100}),
    onPageRendered: ({page}) => rendered.push(page) });
  document.activeElement = button;
  const first = button.click();
  assert.equal(document.activeElement, button);
  assert.equal(button.attributes.get('aria-disabled'), 'true');
  await button.click();
  release();
  await first;
  assert.equal(document.activeElement, button);
  assert.equal(button.attributes.has('aria-disabled'), false);
  assert.deepEqual(requested, ['load', 2]);
  assert.deepEqual(rendered, [2]);

  number.valueAsNumber = 3;
  number.input();
  const second = button.click();
  document.activeElement = focusElsewhere;
  await second;
  assert.equal(document.activeElement, focusElsewhere);
  assert.deepEqual(rendered, [2, 3]);
});
