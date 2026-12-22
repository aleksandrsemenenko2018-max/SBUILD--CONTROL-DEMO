import {binding, unpackMeasurements, validMeasurement} from './estimate-measurement.js';

function estimateQuantity(value) {
  if (typeof value === 'string' && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(value.trim())) {
    return Number(value);
  }
  return value;
}

function normalizeProvenance(row, normalized) {
  for (const key of ['source', 'calculation']) {
    if (row[key] == null) continue;
    if (typeof row[key] !== 'string') return false;
    normalized[key] = row[key];
  }
  if (row.roomSource != null && row.roomLabel == null) return false;
  for (const [key, maxLength] of [['roomLabel', 120], ['roomSource', 2000]]) {
    if (row[key] == null) continue;
    if (typeof row[key] !== 'string' || !row[key].trim()
        || [...row[key].trim()].length > maxLength
        || /[\u0000-\u001F\u007F-\u009F]/u.test(row[key])) return false;
    normalized[key] = row[key].trim();
  }
  if (row.basis == null) return true;
  const { label, unit, quantity, description } = row.basis;
  if (typeof label !== 'string' || typeof unit !== 'string' || typeof description !== 'string'
      || !Number.isFinite(quantity) || quantity <= 0) return false;
  normalized.basis = { label, unit, quantity, description };
  return true;
}

export function normalizeEstimateImportRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new TypeError('Додайте хоча б один рядок кошторису.');
  }
  return Array.from(rows, (row, index) => {
    const invalid = () => new TypeError('Перевірте дані рядка кошторису №' + (index + 1) + '.');
    if (!row || typeof row !== 'object' || Array.isArray(row) || row.measurementVerified === false) throw invalid();

    const label = typeof row.label === 'string' ? row.label.trim() : '';
    const unit = typeof row.unit === 'string' ? row.unit.trim() : '';
    const quantity = estimateQuantity(row.quantity);
    const kind = row.kind ?? '';
    const { page } = row;
    if (!label || !unit || !Number.isFinite(quantity) || quantity <= 0
        || !['', 'work', 'material'].includes(kind)
        || (page != null && (!Number.isSafeInteger(page) || page <= 0))) throw invalid();

    const normalized = { label, unit, quantity };
    if (row.kind != null) normalized.kind = kind;
    if (page !== undefined) normalized.page = page;
    if (!normalizeProvenance(row, normalized)) throw invalid();
    if (row.measurement!=null) {
      if (!validMeasurement(row.measurement,normalized)) throw invalid();
      normalized.measurement = row.measurement;
    }
    return normalized;
  });
}

async function estimateImportRpc(client, procedure, args) {
  const { data, error } = await client.rpc(procedure, args);
  if (error) throw error;
  return data;
}

export function listEstimateImports(client, projectId) {
  return estimateImportRpc(client, 'sbuild_list_estimate_imports', { p_project_id: projectId });
}

export function listEstimateImportVersions(client, { projectId, importId }) {
  return estimateImportRpc(client, 'sbuild_list_estimate_import_versions', {
    p_project_id: projectId,
    p_import_id: importId,
  });
}

export function getEstimateImport(client, { projectId, importId, version }) {
  const args = { p_project_id: projectId, p_import_id: importId };
  if (version != null) args.p_version = version;
  return estimateImportRpc(client, 'sbuild_get_estimate_import', args).then(unpackMeasurements);
}

export async function saveEstimateImport(client, {
  projectId, importId, operationId, expectedVersion, title, rows,
}) {
  const args = {
    p_project_id: projectId,
    p_import_id: importId,
    p_operation_id: operationId,
    p_expected_version: expectedVersion,
    p_title: title,
    p_rows: normalizeEstimateImportRows(rows).map((row,i)=>row.measurement ? {
      ...row, measurement:{...row.measurement,binding:binding(projectId,importId,expectedVersion+1,i)},
    } : row),
  };
  const marks=args.p_rows.flatMap(row=>row.measurement?[row.measurement]:[]);
  if (marks.length) {
    if (marks.some(m=>!m.document?.pdfId)) throw Object.assign(new Error(),{estimateVersionKey:'registeredPdf'});
    const {data,error}=await client.functions.invoke('verify-estimate-pdf',{body:{operation:operationId,marks}});
    if(error || data?.verified!==true) throw Object.assign(new Error(),{estimateVersionKey:'pdfMismatch'});
  }
  return estimateImportRpc(client,'sbuild_save_estimate_import',args);
}
