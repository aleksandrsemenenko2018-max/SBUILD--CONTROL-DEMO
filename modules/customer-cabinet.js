import { readClientReportSnapshot, renderClientReport } from './client-report.js';

export function mountCustomerCabinet({ db, panel, getActor }) {
  const select = panel.querySelector('select');
  const status = panel.querySelector('[role=status]');
  const result = panel.querySelector('[data-customer-reports]');
  let generation = 0;

  function reset() {
    generation++;
    panel.hidden = true;
    select.replaceChildren();
    status.textContent = '';
    result.replaceChildren();
  }

  async function loadReports() {
    const actor = getActor();
    const project = select.value;
    const request = ++generation;
    result.replaceChildren();
    status.textContent = '';
    if (!actor || !project) return;
    const current = () => generation === request && getActor() === actor && select.value === project;
    try {
      const { data, error } = await db.rpc('sbuild_customer_report_snapshots', { p_project_id: project }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      for (const { week_start, report } of data) {
        let knownTotal = 0;
        let unpricedCount = 0;
        for (const [, rows] of report.groups) {
          for (const row of rows) {
            if (row.subtotal === null) unpricedCount++;
            else knownTotal += row.subtotal;
          }
        }
        const clean = readClientReportSnapshot({
          project: report.project, period: report.period, groups: report.groups, knownTotal, unpricedCount
        }, week_start);
        const details = panel.ownerDocument.createElement('details');
        const summary = panel.ownerDocument.createElement('summary');
        summary.textContent = clean.period.start + ' — ' + clean.period.end;
        details.append(summary, renderClientReport(panel.ownerDocument, clean));
        result.append(details);
      }
      if (!data.length) status.textContent = 'Для цього об’єкта немає доступних звітів.';
    } catch {
      if (current()) {
        result.replaceChildren();
        status.textContent = 'Звіти недоступні. Спробуйте оновити.';
      }
    }
  }

  async function open() {
    const actor = getActor();
    const previous = select.value;
    reset();
    if (!actor) return;
    const request = generation;
    panel.hidden = false;
    status.textContent = 'Завантажуємо об’єкти…';
    try {
      const { data, error } = await db.rpc('sbuild_customer_visible_projects', {}, { get: true });
      if (request !== generation || getActor() !== actor) return;
      if (error || !Array.isArray(data)) throw new Error();
      select.replaceChildren(...data.map(row => new Option(row.name, row.project_id)));
      if (data.some(row => row.project_id === previous)) select.value = previous;
      if (!data.length) { status.textContent = 'Немає об’єктів із доступними звітами.'; return; }
      await loadReports();
    } catch {
      if (request === generation && getActor() === actor) status.textContent = 'Об’єкти недоступні. Спробуйте оновити.';
    }
  }

  select.addEventListener('change', loadReports);
  panel.querySelector('[data-customer-refresh]').addEventListener('click', open);
  return { open, reset };
}
