import { localizedUi } from './app-language.js';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const decimalCents = value => typeof value === 'string' && /^\d{1,35}$/.test(value);
const pageSize = 50;

function amount(cents) {
  const value = BigInt(cents);
  return (value / 100n).toLocaleString('uk-UA') + ',' + String(value % 100n).padStart(2, '0') + ' грн';
}

export function mountEstimateWorkerCosts(db, panel) {
  const ui = localizedUi(panel.ownerDocument, 'estimateLabour');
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
    const before = cursor;
    next.hidden = true;
    ui.text(status, 'loading');
    try {
      const { data, error } = await db.rpc('sbuild_owner_estimate_worker_plan_fact', {
        p_project_id: project,
        p_limit: pageSize,
        ...(before ? { p_after_id: before } : {}),
      }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data) || data.length > pageSize || data.some(row =>
        typeof row?.estimate_item_id !== 'string' || !uuid.test(row.estimate_item_id) || row.currency !== 'UAH' || !decimalCents(row.planned_worker_cents)
          || typeof row.actual_incomplete !== 'boolean' ||
          (row.actual_incomplete ? row.actual_worker_cents !== null : !decimalCents(row.actual_worker_cents)))) {
        throw new Error();
      }
      // The RPC orders UUIDs ascending and returns rows strictly after the cursor.
      // Reject the whole page before adding any rows if a cache/backend repeats it.
      let last = before?.toLowerCase();
      for (const row of data) {
        const id = row.estimate_item_id.toLowerCase();
        if (last && id <= last) throw new Error();
        last = id;
      }
      for (const row of data) {
        const planned = BigInt(row.planned_worker_cents);
        const actual = row.actual_incomplete ? null : BigInt(row.actual_worker_cents);
        const line = results.insertRow();
        const state = actual === null ? 'partial' : actual > planned ? 'over' : 'within';
        const quantities = row.actual_quantity + ' / ' + row.planned_quantity + ' ' + row.unit;
        for (const value of [row.description, quantities, amount(planned)]) line.insertCell().textContent = value;
        const amountCell = line.insertCell();
        if (actual === null) ui.text(amountCell, 'unknown');
        else amountCell.textContent = amount(actual);
        ui.text(line.insertCell(), state);
      }
      cursor = data.at(-1)?.estimate_item_id ?? before;
      next.hidden = data.length !== pageSize;
      if (results.rows.length) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (!current()) return;
      next.hidden = !append;
      ui.text(status, 'failed');
    }
  }

  panel.ontoggle = () => { if (panel.open) void load(); else request++; };
  const region = panel.querySelector('[data-estimate-cost-region]');
  region.addEventListener('keydown', event => {
    if (event.target !== region || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !['ArrowLeft', 'ArrowRight'].includes(event.key) || region.scrollWidth <= region.clientWidth) return;
    event.preventDefault();
    region.scrollLeft += event.key === 'ArrowRight' ? 80 : -80;
  });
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
      ui.clear(status);
    },
  };
}
