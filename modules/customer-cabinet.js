import { appendCustomerRechecks } from "./customer-volume-recheck.js";
import { readClientReportSnapshot, renderClientReport } from './client-report.js';

const quantityFormat = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });

function renderPublishedProgress(doc, reports) {
  const section = doc.createElement('section');
  const title = doc.createElement('h3');
  title.textContent = 'Хід робіт за доступними звітами';
  const list = doc.createElement('ol');
  for (const report of reports) {
    const amounts = new Map();
    for (const [, rows] of report.groups) for (const row of rows) {
      if (!/^\d+(?:[.,]\d+)?$/.test(row.quantity) || !row.unit.trim()) continue;
      const quantity = Number(row.quantity.replace(',', '.'));
      const sum = (amounts.get(row.unit) ?? 0) + quantity;
      if (Number.isFinite(sum)) amounts.set(row.unit, sum);
    }
    if (!amounts.size) continue;
    const item = doc.createElement('li');
    item.textContent = [report.period.start + ' — ' + report.period.end,
      ...Array.from(amounts, ([unit, quantity]) => quantityFormat.format(quantity) + ' ' + unit)].join(' · ');
    list.append(item);
  }
  if (!list.childElementCount) return doc.createDocumentFragment();
  section.append(title, list);
  return section;
}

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
      const verifiedReports = [];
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
        verifiedReports.push(clean);
        const details = panel.ownerDocument.createElement('details');
        const summary = panel.ownerDocument.createElement('summary');
        summary.textContent = clean.period.start + ' — ' + clean.period.end;
        details.append(summary, renderClientReport(panel.ownerDocument, clean));
        appendCustomerRechecks({ db, container: details, report: clean, project, isCurrent: current });
        result.append(details);
      }
      result.prepend(renderPublishedProgress(panel.ownerDocument, verifiedReports));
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
