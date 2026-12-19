const maxPending = 32;
// These explicit responses mean this call did not commit. They cannot
// disprove an earlier uncertain attempt with the same operation ID.
const rejectedWithoutCommit = new Set(['PGRST202','22023','42501']);
const movementId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function createInventoryOperation(send, newId = () => crypto.randomUUID()) {
  const retained = new Map();
  let running = false;

  return async (fields, upload, isCurrent = () => true) => {
    if (running || !isCurrent()) return { busy: true };
    running = true;
    try {
      const fingerprint = JSON.stringify(fields);
      let pending = retained.get(fingerprint);
      if (!pending) {
        if (retained.size >= maxPending) return { data: null, error: {
          code: 'SBUILD_PENDING_INVENTORY_LIMIT',
          message: 'Забагато непідтверджених складських рухів. Спочатку повторіть один із попередніх рухів із тими самими даними.',
        } };
        pending = { id: newId(), receipt: undefined, uncertain: false };
        retained.set(fingerprint,pending);
      }
      // An unrelated movement must not replace a replay key that might have committed.
      if (pending.receipt === undefined) {
        try { pending.receipt = await upload(); }
        catch (error) { retained.delete(fingerprint); throw error; }
      }
      if (!isCurrent()) return { busy: true };
      const alreadyUncertain = pending.uncertain;
      pending.uncertain = true;
      const result = await send({
        ...fields.payload,
        p_operation_id: pending.id,
        p_receipt_reference: pending.receipt
      });
      if (result?.error) {
        if (!alreadyUncertain && rejectedWithoutCommit.has(result.error.code)) retained.delete(fingerprint);
        return result;
      }
      // The SQL RPC acknowledges a movement with a UUID. A lost or malformed
      // success response can follow a commit, so keep the same ID and receipt.
      if (typeof result?.data !== 'string' || !movementId.test(result.data)) {
        return { data: null, error: {
          code: 'SBUILD_UNCONFIRMED_INVENTORY',
          message: 'Сервер не підтвердив складський рух. Повторіть із тими самими даними.',
        } };
      }
      retained.delete(fingerprint);
      return result;
    } finally {
      running = false;
    }
  };
}
