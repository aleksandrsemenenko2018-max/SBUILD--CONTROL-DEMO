const movementId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function createInventoryOperation(send, newId = () => crypto.randomUUID()) {
  let pending;
  let running = false;

  return async (fields, upload) => {
    if (running) return { busy: true };
    running = true;
    try {
      const fingerprint = JSON.stringify(fields);
      if (!pending || pending.fingerprint !== fingerprint) {
        pending = { id: newId(), fingerprint, receipt: undefined };
      }
      // Preserve the exact uploaded path and operation ID on an interrupted retry.
      if (pending.receipt === undefined) pending.receipt = await upload();
      const result = await send({
        ...fields.payload,
        p_operation_id: pending.id,
        p_receipt_reference: pending.receipt
      });
      if (result?.error) return result;
      // The SQL RPC acknowledges a movement with a UUID. A lost or malformed
      // success response can follow a commit, so keep the same ID and receipt.
      if (typeof result?.data !== 'string' || !movementId.test(result.data)) {
        return { data: null, error: {
          code: 'SBUILD_UNCONFIRMED_INVENTORY',
          message: 'Сервер не підтвердив складський рух. Повторіть із тими самими даними.',
        } };
      }
      pending = null;
      return result;
    } finally {
      running = false;
    }
  };
}
