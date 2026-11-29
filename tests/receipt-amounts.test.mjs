import assert from 'node:assert/strict';
import test from 'node:test';
import { recognizeReceiptAmounts } from '../modules/receipt-amounts.js';

test('reads explicit receipt amounts at exact minor-unit precision for review', () => {
  assert.deepEqual(recognizeReceiptAmounts('ПІДСУМОК БЕЗ ПДВ: 100,00 грн\nПДВ 20,01 ГРН.\nДО СПЛАТИ 120,01 UAH'), {
    status: 'review_required',
    candidates: {
      subtotal: { currency: 'UAH', minor: 10000 },
      tax: { currency: 'UAH', minor: 2001 },
      total: { currency: 'UAH', minor: 12001 },
    },
    issues: [],
  });
});

test('blocks conflicting totals and ambiguous currencies and never infers tax', () => {
  const result = recognizeReceiptAmounts('TOTAL 12.34 EUR\nTOTAL DUE 23.45 EUR\nVAT 20%');
  assert.deepEqual(result.candidates, {});
  assert.deepEqual(result.issues, ['total', 'tax']);
  assert.deepEqual(recognizeReceiptAmounts('SUBTOTAL 1.00 EUR\nVAT 0.20 PLN\nTOTAL 1.21 EUR').issues, ['currency']);
  assert.deepEqual(recognizeReceiptAmounts('SUBTOTAL 1.00 EUR\nVAT 0.20 EUR\nTOTAL 1.21 EUR').issues, ['arithmetic']);
  assert.deepEqual(recognizeReceiptAmounts('TOTAL 123.00').issues, ['total']);
});
