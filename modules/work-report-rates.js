const pageSize = 200;
const columns = 'id,project_id,zone_id,worker_id,description,quantity,unit,status,work_date,worker_rate,client_rate';

function legacyQuery(client, { projectId, start, end, reportIds, finalOnly }, after) {
  let request = client.from('sbuild_work_reports').select(columns).order('id').limit(pageSize);
  if (projectId) request = request.eq('project_id', projectId);
  if (start) request = request.gte('work_date', start);
  if (end) request = request.lte('work_date', end);
  if (reportIds) request = request.in('id', reportIds);
  if (finalOnly) request = request.eq('status', 'owner_approved');
  if (after) request = request.gt('id', after);
  return request;
}

export async function readOwnerWorkReportRates(client, allowed, filters = {}) {
  const { projectId, start, end, reportIds, finalOnly = true, includeSource = false } = filters;
  if (reportIds?.length === 0) return includeSource ? { rows:[], fromRpc:false } : [];
  const rows = [];
  let after = null;
  let legacy = false;
  const options = { projectId, start, end, reportIds, finalOnly };
  const requireAccess = () => {
    if (!allowed()) throw new Error('Доступ до цін замовника змінився.');
  };

  for (;;) {
    requireAccess();
    let result;
    if (!legacy) {
      const filters = {
        p_project_id: projectId, p_start: start, p_end: end,
        p_report_ids: reportIds, p_final_only: finalOnly, p_after_id: after,
      };
      const args = Object.fromEntries(Object.entries(filters).filter(([, value]) => value != null));
      result = await client.rpc('sbuild_owner_work_report_rates', args, { get: true });
      requireAccess();
      // During staged rollout an unavailable endpoint can fall back to the old owner query only.
      legacy = result.error?.code === 'PGRST202';
    }
    if (legacy) result = await legacyQuery(client, options, after);
    requireAccess();
    if (result.error) throw result.error;
    if (includeSource && !Array.isArray(result.data)) throw new Error('Не вдалося звірити ставки за звітами.');
    const page = result.data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return includeSource ? { rows, fromRpc:!legacy } : rows;
    const cursor = page.at(-1)?.id;
    if (!cursor || cursor === after) throw new Error('Не вдалося продовжити читання звітів.');
    after = cursor;
  }
}
