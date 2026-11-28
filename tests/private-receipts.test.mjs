import assert from 'node:assert/strict';
import test from 'node:test';
import { ownerExpenseSummary, privateReceiptMime } from '../modules/private-receipts.js';

test('prepares only a supported private receipt object within the currently selected project', () => {
  assert.equal(privateReceiptMime('project-a/file.PDF', 'project-a'), 'application/pdf');
  assert.equal(privateReceiptMime('project-a/file.jpeg', 'project-a'), 'image/jpeg');
  assert.equal(privateReceiptMime('project-a/file.webp', 'project-a'), 'image/webp');
  for (const candidate of ['other-project/file.jpg', 'project-a/photo.svg', 'project-a/../file.jpg', 'https://seller.example/receipt.pdf']) {
    assert.equal(privateReceiptMime(candidate, 'project-a'), null);
  }
});

test('reads only the narrow owner expense RPC and does not fall back after denial', async () => {
  const result = { data: null, error: { code: '42501' } };
  const client = {
    async rpc(name, args, options) {
      assert.equal(name, 'sbuild_owner_expense_summary');
      assert.deepEqual(args, { p_project_id: 'project-a', p_include_items: true });
      assert.equal(options.get, true);
      return result;
    },
    from() { assert.fail('Denied roles must not query legacy tables in fallback'); },
  };
  assert.deepEqual(await ownerExpenseSummary(client, 'project-a'), result);
});
