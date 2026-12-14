const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const decimalCents = value => typeof value === 'string' && /^\d{1,35}$/.test(value);
const pageSize = 50;

function amount(cents) {
  const value = BigInt(cents);
  return (value / 100n).toLocaleString('uk-UA') + ',' + String(value % 100n).padStart(2, '0') + ' грн';
}

export function mountEstimateWorkerCosts(db, panel) {
  const status = panel.querySelector('[role=status]');
  const results = panel.querySelector('tbody');
  const next = panel.querySelector('[data-estimate-cost-next]');
  let actor;
  let project;
  let request = 0;
  let cursor;

  async function load(append = false) {
    if (!actor || !project || !panel.open) return;
    const ticket = ++request;
    const current = () => ticket === request && panel.open;
    if (!append) {
      cursor = undefined;
      results.replaceChildren();
    }
    next.hidden = true;
    status.textContent = 'Завантажуємо план і факт…';
    try {
      const { data, error } = await db.rpc('sbuild_owner_estimate_worker_plan_fact', {
        p_project_id: project,
        p_limit: pageSize,
        ...(cursor ? { p_after_id: cursor } : {}),
      }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data) || data.length > pageSize || data.some(row =>
        !uuid.test(row.estimate_item_id) || row.currency !== 'UAH' || !decimalCents(row.planned_worker_cents)
          || typeof row.actual_incomplete !== 'boolean' ||
          (row.actual_incomplete ? row.actual_worker_cents !== null : !decimalCents(row.actual_worker_cents)))) {
        throw new Error();
      }
      for (const row of data) {
        const planned = BigInt(row.planned_worker_cents);
        const actual = row.actual_incomplete ? null : BigInt(row.actual_worker_cents);
        const line = results.insertRow();
        const state = actual === null ? 'Неповні дані' : actual > planned ? 'Перевищення' : 'У межах плану';
        const quantities = row.actual_quantity + ' / ' + row.planned_quantity + ' ' + row.unit;
        for (const value of [row.description, quantities, amount(planned), actual === null ? 'Невідомо' : amount(actual), state]) {
          line.insertCell().textContent = value;
        }
      }
      cursor = data.at(-1)?.estimate_item_id;
      next.hidden = data.length !== pageSize;
      status.textContent = results.rows.length ? '' : 'Погоджених позицій із фіксованою ставкою немає.';
    } catch {
      if (!current()) return;
      next.hidden = !append;
      status.textContent = 'Не вдалося отримати план і факт за кошторисом.';
    }
  }

  panel.ontoggle = () => { if (panel.open) void load(); else request++; };
  next.onclick = () => void load(true);
  return {
    setScope(nextActor, nextProject) {
      if (actor === nextActor && project === nextProject) return;
      actor = nextActor;
      project = nextProject;
      request++;
      cursor = undefined;
      panel.open = false;
      panel.hidden = !actor || !project;
      next.hidden = true;
      results.replaceChildren();
      status.textContent = '';
    },
  };
}
