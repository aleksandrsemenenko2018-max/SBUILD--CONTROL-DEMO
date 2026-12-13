import { todayInKyiv } from './timekeeping-payroll.js';

const reportFields = 'id,project_id,worker_id,work_date,description,quantity,unit,status';
const pageSize = 200;
const quantities = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });
const statusLabels = {
  submitted: 'Подано на погодження',
  foreman_approved: 'Погоджено виконробом',
  owner_approved: 'Затверджено директором',
  returned: 'Повернуто на виправлення',
};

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
  while (isCurrent()) {
    let query = db.from('sbuild_work_reports').select(reportFields)
      .eq('worker_id', actor).eq('project_id', project)
      .gte('work_date', start).lte('work_date', end).order('id').limit(pageSize);
    if (cursor) query = query.gt('id', cursor);
    const { data, error } = await query;
    if (!isCurrent()) return [];
    if (error || !Array.isArray(data)) throw new Error('Worker report list unavailable');
    for (const row of data) {
      if (row.worker_id !== actor || row.project_id !== project || !calendarDate(row.work_date) ||
          row.work_date < start || row.work_date > end) continue;
      const { id, work_date, description, quantity, unit, status } = row;
      rows.push({ id, work_date, description, quantity, unit, status });
    }
    if (data.length < pageSize) {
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
  panel.innerHTML = `
    <summary>Виробіток за період</summary>
    <form>
      <label>Об’єкт<select name="project" aria-label="Об’єкт" required></select></label>
      <label>Період<select name="mode">
        <option value="week">Тиждень</option><option value="custom">Власний період</option>
      </select></label>
      <label>Дата в тижні<input name="week" type="date"></label>
      <fieldset hidden>
        <legend>Дати включно</legend>
        <label>З<input name="start" type="date"></label>
        <label>До<input name="end" type="date"></label>
      </fieldset>
      <button type="submit">Показати виробіток</button>
    </form>
    <p role="status"></p>
    <ul aria-label="Обсяги за одиницями"></ul>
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
    message.textContent = '';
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
    project.replaceChildren(new Option('Оберіть об’єкт', ''), ...access.projects.map(item => new Option(item.name, item.id)));
    if (actor !== access.worker) {
      actor = access.worker;
      panel.open = false;
      defaultDates();
    } else if (access.projects.some(item => item.id === previous)) project.value = previous;
    panel.hidden = !actor;
    form.hidden = !access.projects.length;
    if (actor && !access.projects.length) message.textContent = 'Немає доступних об’єктів.';
  }

  function renderRows(rows) {
    const document = panel.ownerDocument;
    for (const [unit, total] of summarizeWorkerReports(rows)) {
      const item = document.createElement('li');
      item.textContent = quantities.format(total) + ' ' + unit;
      summary.append(item);
    }
    if (!rows.length) return;
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const label of ['Дата', 'Робота', 'Обсяг', 'Стан']) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      header.append(cell);
    }
    const body = table.createTBody();
    for (const item of rows) {
      const row = body.insertRow();
      for (const value of [item.work_date, item.description, item.quantity + ' ' + item.unit,
        Object.hasOwn(statusLabels, item.status) ? statusLabels[item.status] : '—']) row.insertCell().textContent = value;
    }
    result.replaceChildren(table);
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
      message.textContent = 'Оберіть доступний об’єкт.';
      return;
    }
    const period = selectedPeriod();
    if (!period) {
      message.textContent = 'Перевірте дати періоду.';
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
    message.textContent = 'Завантаження…';
    try {
      const rows = await readWorkerReportPeriod(db, { actor: worker, project: projectId, ...period }, isCurrent);
      if (!isCurrent()) return;
      renderRows(rows);
      message.textContent = period.start + ' — ' + period.end + (rows.length ? '. Звітів: ' + rows.length : '. За цей період звітів немає.');
    } catch {
      if (isCurrent()) message.textContent = 'Не вдалося завантажити виробіток. Спробуйте ще раз.';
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
  return { sync, reset };
}
