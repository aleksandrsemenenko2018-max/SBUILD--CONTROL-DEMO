import assert from 'node:assert/strict';
import test from 'node:test';
import { clientReceiptImageMime, receiptMask } from '../modules/client-report-receipts.js';

test('only same-project private receipt images can be listed for embedding', () => {
  assert.equal(clientReceiptImageMime('project/image.PNG', 'project'), 'image/png');
  for (const path of ['project/receipt.pdf', 'other/project.png', 'project/sub/receipt.jpg', 'https://example.invalid/receipt.png']) {
    assert.equal(clientReceiptImageMime(path, 'project'), null);
  }
});

test('opaque redaction bounds are rounded outward and clipped to the exported raster', () => {
  assert.deepEqual(receiptMask({ x: 15.3, y: 12.8 }, { x: -2, y: 5.2 }, 10, 10), [0, 5, 10, 5]);
  assert.equal(receiptMask({ x: -10, y: 3 }, { x: -3, y: 9 }, 10, 10), null);
});
