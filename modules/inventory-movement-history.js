import { localizedUi } from './app-language.js';
import { todayInKyiv } from './timekeeping-payroll.js';

const kinds = new Set(['receipt', 'issue', 'return', 'transfer_in', 'transfer_out', 'writeoff', 'adjustment']);
const pageSize = 30;
const dates = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Kyiv' });

export function mountInventoryMovementHistory(db, panel, getScope) {
  const ui = localizedUi(panel.ownerDocument, 'stockHistory');
  const form = panel.querySelector('form');
  const list = panel.querySelector('ol');
  const status = panel.querySelector('[role=status]');
  const next = panel.querySelector('[data-movement-next]');
  let revision = 0;
  let displayed;
  let cursor;
  let activeRange;
  let request;

  function reset() {
    if (form.elements.search) form.elements.search.value='';
    if (form.elements.kind) form.elements.kind.value='';
    if (form.elements.order) form.elements.order.value='latest';
    revision++;
    displayed = undefined;
    cursor = undefined;
    activeRange = undefined;
    request = undefined;
    panel.open = false;
    panel.hidden = true;
    list.replaceChildren();
    next.hidden = true;
    next.removeAttribute('aria-disabled');
    ui.clear(status);
  }

  function sync() {
    const fresh = getScope();
    if (displayed?.actor !== fresh?.actor || displayed?.project !== fresh?.project) reset();
    displayed = fresh;
    panel.hidden = !fresh;
  }

  async function read() {
    if (!panel.open || !displayed || !activeRange || request) return;
    const before = cursor;
    const scope = displayed;
    const version = revision;
    const lock = {};
    request = lock;
    const valid = () => version === revision && request === lock && panel.open &&
      getScope()?.project === scope.project && getScope()?.actor === scope.actor;
    const document = panel.ownerDocument;
    if (document.activeElement === next) next.setAttribute('aria-disabled', 'true');
    else next.disabled = true;
    ui.text(status, 'loading');
    try {
      const { search, kind, order } = activeRange;
      const filtered = search || kind || order==='oldest';
      const { data, error } = await db.rpc(filtered ? 'sbuild_find_inventory_movements' : 'sbuild_inventory_movement_history', {
        p_project_id: scope.project, p_start: activeRange.start, p_end: activeRange.end, p_limit: pageSize,
        ...(before ? { p_before_created_at: before.created_at, p_before_id: before.id } : {}),
        ...(filtered ? { p_search:search,p_kind:kind,p_order:order } : {}),
      }, { get: true });
      if (!valid()) return;
      if (error || !Array.isArray(data) || data.some(row => row.project_id !== scope.project)) throw new Error();
      const rows = data.map(row => {
        const entry = list.ownerDocument.createElement('li');
        ui.text(entry, 'line', t => ({message: [dates.format(new Date(row.created_at)),
          kinds.has(row.kind) ? t('stockHistory.' + row.kind) : row.kind,
          row.material_name, row.quantity + ' ' + row.unit].join(' · ')}));
        return entry;
      });
      list.append(...rows);
      cursor = data.at(-1) || before;
      if (list.children.length) ui.clear(status);
      else ui.text(status, 'empty');
      ui.text(next, 'more');
      const exhausted = data.length < pageSize;
      if (exhausted && document.activeElement === next) {
        const last = list.lastElementChild ?? form.querySelector('button[type=submit]');
        if (last === list.lastElementChild) last.tabIndex = -1;
        last?.focus();
      }
      next.hidden = exhausted;
    } catch {
      if (valid()) {
        ui.text(status, 'failed');
        ui.text(next, 'retry');
        next.hidden = false;
      }
    } finally {
      if (request === lock) {
        request = undefined;
        next.disabled = false;
        next.removeAttribute('aria-disabled');
      }
    }
  }

  function start() {
    const { from, to } = form.elements;
    revision++;
    request = cursor = undefined;
    list.replaceChildren();
    next.hidden = true;
    next.removeAttribute('aria-disabled');
    if (!from.value || !to.value || from.value > to.value) {
      ui.text(status, 'invalid');
      activeRange = undefined;
      return;
    }
    activeRange = { start: from.value, end: to.value, search: form.elements.search?.value.trim() || '',
      kind: form.elements.kind?.value || '', order: form.elements.order?.value || 'latest' };
    void read();
  }

  form.onsubmit = event => { event.preventDefault(); start(); };
  next.onclick = () => void read();
  panel.ontoggle = () => {
    if (!panel.open) {
      revision++;
      request = undefined;
      return;
    }
    if (!displayed) return;
    if (!form.elements.to.value) {
      const today = todayInKyiv();
      form.elements.to.value = today;
      form.elements.from.value = new Date(Date.parse(today + 'T00:00:00Z') - 29 * 86400000).toISOString().slice(0, 10);
    }
    start();
  };
  return { sync, reset };
}
