import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('removing a keyboard-focused measurement keeps focus in the same part of a long draft', () => {
  const markup = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
  const code = markup.match(/^\$\("addMeasure"\)\.onclick=\(\)=>\{.*?^\};/ms)?.[0];
  assert.ok(code);
  const document = { activeElement: null, createElement: () => control() };
  const control = (value = '') => ({ value, focus() { document.activeElement = this; }, setAttribute() {} });
  const button = control(), measureBox = { children: [], append(row) { this.children.push(row); },
    get firstElementChild() { return this.children[0]; } };
  function createRow() {
    const description = control(), quantity = control(), unit = control();
    const row = { description, quantity, unit, cloneNode: createRow,
      append(remove) { this.removeButton = remove; },
      get nextElementSibling() { return measureBox.children[measureBox.children.indexOf(this) + 1] ?? null; },
      get previousElementSibling() { return measureBox.children[measureBox.children.indexOf(this) - 1] ?? null; },
      querySelector(selector) { return selector === 'select' ? unit : selector === '[name="measureDescription"]' ? description : null; },
      querySelectorAll(selector) { return selector === 'input' ? [description, quantity] : []; },
      remove() {
        if ([this.description, this.quantity, this.unit, this.removeButton].includes(document.activeElement)) document.activeElement = null;
        measureBox.children.splice(measureBox.children.indexOf(this), 1);
      } };
    return row;
  }
  measureBox.append(createRow());
  new Function('$', 'document', 'maxReportMeasures', code)(id => id === 'addMeasure' ? button : measureBox, document, 30);
  while (measureBox.children.length < 30) button.onclick();
  measureBox.children.forEach((row, index) => {row.quantity.value = String(index + 1); row.description.value = 'Робота ' + index;});
  const middle = measureBox.children[14], successor = measureBox.children[15];
  middle.removeButton.focus();
  middle.removeButton.onclick();
  assert.equal(measureBox.children.length, 29);
  assert.equal(measureBox.children[14], successor);
  assert.equal(document.activeElement, successor.description);
  assert.equal(successor.quantity.value, '16');
  const last = measureBox.children.at(-1), predecessor = measureBox.children.at(-2);
  last.removeButton.focus();
  last.removeButton.onclick();
  assert.equal(document.activeElement, predecessor.description);
  assert.equal(predecessor.quantity.value, '29');
  const elsewhere = control();
  elsewhere.focus();
  measureBox.children.at(-1).removeButton.onclick();
  assert.equal(document.activeElement, elsewhere);
});
