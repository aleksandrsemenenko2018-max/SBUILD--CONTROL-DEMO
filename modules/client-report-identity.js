const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const unavailable = () => ({ status: 'unavailable' });

export function createClientReportIdentityAdapter(client) {
  async function writeId(name, payload, expected) {
    const { data, error } = await client.rpc(name, payload);
    if (error) throw error;
    if (!uuid(data) || (expected && data !== expected)) throw new Error('Report identity not confirmed');
    return data;
  }

  return {
    async issue({ projectId, start, end, operationId, selection }) {
      if (!uuid(projectId) || !uuid(operationId)
        || !(selection?.kind === 'confirmed-none' && selection.reportId === null
          || selection?.kind === 'explicit-reference' && uuid(selection.reportId))) {
        throw new TypeError('Require explicit predecessor choice or confirmed-none');
      }
      return writeId('sbuild_issue_client_report_identity', {
        p_project_id: projectId, p_start: start, p_end: end, p_operation_id: operationId,
        p_predecessor_id: selection.reportId, p_confirm_none: selection.kind === 'confirmed-none'
      });
    },
    async cancel({ projectId, reportId }) {
      if (!uuid(projectId) || !uuid(reportId)) throw new TypeError('Require exact report identity');
      return writeId('sbuild_cancel_client_report_identity',
        { p_project_id: projectId, p_report_id: reportId }, reportId);
    },
    async read({ projectId, reportId }) {
      if (!uuid(projectId) || !uuid(reportId)) return unavailable();
      try {
        const { data, error } = await client.rpc('sbuild_client_report_predecessor',
          { p_project_id: projectId, p_report_id: reportId });
        if (error || !Array.isArray(data) || data.length !== 1) return unavailable();
        const row = data[0];
        if (row?.project_id !== projectId || row.report_id !== reportId) return unavailable();
        if (row.status === 'confirmed-none' && row.predecessor_id === null)
          return { status: 'confirmed-none' };
        if (row.status === 'confirmed-reference' && uuid(row.predecessor_id) && row.predecessor_id !== reportId)
          return { status: 'confirmed-reference', reportId: row.predecessor_id };
        return unavailable();
      } catch {
        return unavailable();
      }
    }
  };
}
