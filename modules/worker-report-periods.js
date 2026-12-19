import { getAppLanguage, mountAppLanguage } from './app-language.js';
import { todayInKyiv } from './timekeeping-payroll.js';

const reportFields = 'id,project_id,worker_id,work_date,description,quantity,unit,status';
const pageSize = 200;
const supportedStatuses = new Set(['submitted', 'foreman_approved', 'owner_approved', 'returned']);
const presentationLocales = { uk: 'uk-UA', ru: 'ru-RU', en: 'en-GB' };
const dates = new Map();
const quantities = new Map();
for (const [language, locale] of Object.entries(presentationLocales)) {
  dates.set(language, new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone: 'UTC' }));
  quantities.set(language, new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }));
}

function calendarDate(value) {
  if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith('0000-')) return null;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function workerReportPeriod({ mode, week, start, end }) {
  if (mode === 'week') {
    const day = calendarDate(week);
    if (!day) return null;
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
    start = day.toISOString().slice(0, 10);
    day.setUTCDate(day.getUTCDate() + 6);
    end = day.toISOString().slice(0, 10);
  } else if (mode !== 'custom') return null;
  return calendarDate(start) && calendarDate(end) && start <= end ? { start, end } : null;
}

export async function readWorkerReportPeriod(db, { actor, project, start, end }, isCurrent = () => true) {
  if (!actor || !project || !workerReportPeriod({ mode: 'custom', start, end })) return [];
  const rows = [];
  let cursor;
  let expected = null;
  let read = 0;
  while (isCurrent()) {
    const table = db.from('sbuild_work_reports');
    // The server may impose a lower row cap than our requested page size.
    // Count the exact scoped query once; without a count, read to an empty page.
    let query = (cursor ? table.select(reportFields) : table.select(reportFields, { count: 'exact' }))
      .eq('worker_id', actor).eq('project_id', project)
      .gte('work_date', start).lte('work_date', end).order('id').limit(pageSize);
    if (cursor) query = query.gt('id', cursor);
    const { data, count, error } = await query;
    if (!isCurrent()) return [];
    if (error || !Array.isArray(data)) throw new Error('Worker report list unavailable');
    if (!cursor && Number.isSafeInteger(count) && count >= 0) expected = count;
    read += data.length;
    if (expected !== null && (read > expected || (!data.length && read < expected))) {
      throw new Error('Worker report period is incomplete; reload the period');
    }
    for (const row of data) {
      if (row.worker_id !== actor || row.project_id !== project || !calendarDate(row.work_date) ||
          row.work_date < start || row.work_date > end) continue;
      const { id, work_date, description, quantity, unit, status } = row;
      rows.push({ id, work_date, description, quantity, unit, status });
    }
    if (!data.length || read === expected) {
      return rows.sort((left, right) =>
        right.work_date.localeCompare(left.work_date) || left.id.localeCompare(right.id));
    }
    const lastId = data.at(-1).id;
    if (!lastId || (cursor && lastId <= cursor)) throw new Error('Worker report cursor did not advance');
    cursor = lastId;
  }
  return [];
}

export function summarizeWorkerReports(rows) {
  const totals = new Map();
  for (const { quantity, unit } of rows) {
    if (!unit || (typeof quantity !== 'number' && typeof quantity !== 'string') ||
        String(quantity).trim() === '' || !Number.isFinite(Number(quantity))) continue;
    totals.set(unit, (totals.get(unit) ?? 0) + Number(quantity));
  }
  return totals;
}

export function mountWorkerReportPeriods({ db, panel, getState }) {
  const document = panel.ownerDocument;
  const i18n = getAppLanguage(document) ?? mountAppLanguage({ document });
  panel.innerHTML = `
    <summary data-i18n="workerReports.heading"></summary>
    <form>
      <label><span data-i18n="workerReports.project"></span><select name="project" data-i18n-label="workerReports.project" required></select></label>
      <label><span data-i18n="workerReports.period"></span><select name="mode">
        <option value="week" data-i18n="workerReports.week"></option>
        <option value="custom" data-i18n="workerReports.custom"></option>
      </select></label>
      <label><span data-i18n="workerReports.weekDate"></span><input name="week" type="date"></label>
      <fieldset hidden>
        <legend data-i18n="workerReports.inclusive"></legend>
        <label><span data-i18n="workerReports.from"></span><input name="start" type="date"></label>
        <label><span data-i18n="workerReports.to"></span><input name="end" type="date"></label>
      </fieldset>
      <button type="submit" data-i18n="workerReports.submit"></button>
    </form>
    <p role="status"></p>
    <ul data-i18n-label="workerReports.totals"></ul>
    <div data-period-reports></div>`;
  const form = panel.querySelector('form');
  const message = panel.querySelector('[role="status"]');
  const summary = panel.querySelector('ul');
  const result = panel.querySelector('[data-period-reports]');
  const button = form.querySelector('button');
  const dateRange = form.querySelector('fieldset');
  const { project, mode, week, start, end } = form.elements;
  let generation = 0;
  let actor;
  let accessKey;

  function clear() {
    generation++;
    i18n.setPlainText(message, '');
    summary.replaceChildren();
    result.replaceChildren();
    button.disabled = false;
  }

  function defaultDates() {
    mode.value = 'week';
    week.value = todayInKyiv();
    const period = workerReportPeriod({ mode: 'week', week: week.value });
    start.value = period.start;
    end.value = period.end;
    setPeriodFields();
  }

  function setPeriodFields() {
    const weekly = mode.value === 'week';
    week.closest('label').hidden = !weekly;
    week.disabled = !weekly;
    dateRange.hidden = weekly;
    dateRange.disabled = weekly;
  }

  function getAccess() {
    const { user, profile, projects = [] } = getState();
    const worker = profile?.role === 'worker' && profile.active && user?.id;
    return { worker, projects: worker ? projects : [] };
  }

  function sync() {
    const access = getAccess();
    const nextKey = JSON.stringify([access.worker, access.projects.map(item => item.id)]);
    if (accessKey !== nextKey) clear();
    accessKey = nextKey;
    const previous = project.value;
    const prompt = new Option('', '');
    i18n.setText(prompt, 'workerReports.chooseProject');
    project.replaceChildren(prompt, ...access.projects.map(item => new Option(item.name, item.id)));
    if (actor !== access.worker) {
      actor = access.worker;
      panel.open = false;
      defaultDates();
    } else if (access.projects.some(item => item.id === previous)) project.value = previous;
    panel.hidden = !actor;
    form.hidden = !access.projects.length;
    if (actor && !access.projects.length) i18n.setText(message, 'workerReports.noProjects');
  }

  function formatDate(value) {
    return dates.get(i18n.language).format(calendarDate(value));
  }

  function setQuantity(element, value, unit) {
    const numeric = value == null || String(value).trim() === '' ? NaN : Number(value);
    i18n.setText(element, 'workerReports.quantityValue', () => ({
      quantity: Number.isFinite(numeric) ? quantities.get(i18n.language).format(numeric) : '—',
      unit: unit ?? '',
    }));
  }

  function renderRows(rows) {
    for (const [unit, total] of summarizeWorkerReports(rows)) {
      const item = document.createElement('li');
      setQuantity(item, total, unit);
      summary.append(item);
    }
    if (!rows.length) return;
    const table = document.createElement('table');
    table.style.minWidth = '34rem';
    i18n.setText(table.createCaption(), 'workerReports.tableTitle');
    const header = table.createTHead().insertRow();
    for (const key of ['date', 'work', 'quantity', 'state']) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      i18n.setText(cell, 'workerReports.' + key);
      header.append(cell);
    }
    const body = table.createTBody();
    for (const item of rows) {
      const row = body.insertRow();
      const date = document.createElement('time');
      date.dateTime = item.work_date;
      i18n.setText(date, 'workerReports.dateValue', () => ({ date: formatDate(item.work_date) }));
      row.insertCell().append(date);
      row.insertCell().textContent = item.description;
      const quantity = row.insertCell();
      setQuantity(quantity, item.quantity, item.unit);
      quantity.style.textAlign='end';
      quantity.style.fontVariantNumeric='tabular-nums';
      const state = row.insertCell();
      if (supportedStatuses.has(item.status)) i18n.setText(state, 'workerReports.status.' + item.status);
      else state.textContent = '—';
    }
    const region=document.createElement('div');
    region.setAttribute('role','region');
    region.dataset.workerPeriodTable='';
    region.setAttribute('data-i18n-label','workerReports.tableTitle');
    region.tabIndex=0;
    region.style.overflowX='auto';
    region.append(table);
    result.replaceChildren(region);
    i18n.render();
  }

  function selectedPeriod() {
    return workerReportPeriod({ mode: mode.value, week: week.value, start: start.value, end: end.value });
  }

  form.addEventListener('input', () => {
    setPeriodFields();
    clear();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clear();
    const { worker, projects } = getAccess();
    const projectId = project.value;
    if (!worker || !projects.some(item => item.id === projectId)) {
      i18n.setText(message, 'workerReports.selectAccessible');
      return;
    }
    const period = selectedPeriod();
    if (!period) {
      i18n.setText(message, 'workerReports.invalidPeriod');
      return;
    }
    const request = generation;
    function isCurrent() {
      const access = getAccess();
      const selected = selectedPeriod();
      return request === generation && worker === access.worker &&
        access.projects.some(item => item.id === projectId) && project.value === projectId &&
        selected?.start === period.start && selected.end === period.end;
    }
    button.disabled = true;
    i18n.setText(message, 'status.loading');
    try {
      const rows = await readWorkerReportPeriod(db, { actor: worker, project: projectId, ...period }, isCurrent);
      if (!isCurrent()) return;
      renderRows(rows);
      i18n.setText(message, rows.length ? 'workerReports.results' : 'workerReports.empty', () => ({
        start: formatDate(period.start), end: formatDate(period.end),
        count: quantities.get(i18n.language).format(rows.length),
      }));
    } catch {
      if (isCurrent()) i18n.setText(message, 'workerReports.loadError');
    } finally {
      if (isCurrent()) button.disabled = false;
    }
  });

  function reset() {
    clear();
    actor = undefined;
    accessKey = undefined;
    project.replaceChildren();
    form.hidden = true;
    panel.open = false;
    panel.hidden = true;
  }

  defaultDates();
  sync();
  i18n.render();
  return { sync, reset };
}
