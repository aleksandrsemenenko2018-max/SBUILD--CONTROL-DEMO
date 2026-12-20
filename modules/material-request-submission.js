const table = 'sbuild_material_requests';
const columns = 'id,project_id,zone_id,requested_by,work_type,material_name,unit,quantity';
const ambiguousStatuses = new Set([0, 502, 503, 504]);
const fields = ['id','project_id','zone_id','requested_by','work_type','material_name','unit'];

// A click after a transport interruption must not allocate a second request ID.
export function createMaterialRequestSubmission(db) {
  let owner;
  let pending = new Map();
  return async function submit(payload, { epoch, role, isCurrent }) {
    const identity = JSON.stringify([payload.requested_by, epoch, role]);
    if (owner !== identity) {
      owner = identity;
      pending = new Map();
    }
    const attempts = pending;
    const key = JSON.stringify(payload);
    const retryId = attempts.get(key);
    const request = { ...payload, id: retryId ?? crypto.randomUUID() };
    const result = await db.from(table).insert(request);
    if (!result.error) {
      attempts.delete(key);
      return;
    }
    if (ambiguousStatuses.has(result.status)) attempts.set(key, request.id);
    if (retryId && result.error.code === '23505' && isCurrent()) {
      const found = await db.from(table).select(columns).eq('id', retryId).eq('project_id',request.project_id)
        .eq('requested_by',request.requested_by).maybeSingle();
      if (!found.error && found.data && fields.every(field => found.data[field] === request[field]) &&
          Number(found.data.quantity) === request.quantity) {
        attempts.delete(key);
        return;
      }
    }
    if (ambiguousStatuses.has(result.status) || (retryId && result.error.code === '23505')) {
      throw { ...result.error, materialRequestUnconfirmed: true };
    }
    throw result.error;
  };
}
