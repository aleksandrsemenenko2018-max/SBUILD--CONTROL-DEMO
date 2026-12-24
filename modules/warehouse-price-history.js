import { localizedUi } from './app-language.js';

const movementDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv', calendar: 'gregory', numberingSystem: 'latn',
  year: 'numeric', month: '2-digit', day: '2-digit',
});

function dateInKyiv(timestamp) {
  const instant = new Date(timestamp);
  if (timestamp == null || !Number.isFinite(instant.getTime())) return '—';
  const parts = Object.fromEntries(movementDay.formatToParts(instant).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function mountWarehousePriceHistory(sb, root, getContext) {
  const doc = root.ownerDocument;
  const ui = localizedUi(doc, 'stockHistory');
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const list = doc.createElement('ul');
  const more = doc.createElement('button');
  more.type = 'button';
  ui.text(more, 'more');
  root.append(status, list, more);
  const pageSize = 30;
  const format = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = value => value == null || !Number.isFinite(Number(value)) ? '—' : format.format(Number(value));
  let revision = 0;
  let current;
  let cursor;

  function reset() {
    revision++;
    current = cursor = null;
    ui.clear(status);
    list.replaceChildren();
    more.hidden = true;
    root.hidden = true;
  }

  async function read() {
    if (!current || more.disabled) return;
    const ticket = revision;
    const { actor, project } = current;
    const valid = () => {
      const next = getContext();
      return revision === ticket && next.actor === actor && next.project === project;
    };
    more.disabled = true;
    ui.text(status, 'pricesLoading');
    try {
      const { data, error } = await sb.rpc('sbuild_owner_inventory_price_history', {
        p_project_id: project, p_limit: pageSize,
        p_before_created_at: cursor?.created_at ?? null, p_before_id: cursor?.id ?? null
      });
      if (!valid()) return;
      if (error) throw error;
      if (!Array.isArray(data) || data.some(row => row.project_id !== project)) throw new Error('Отримано дані іншого об’єкта.');
      for (const row of data) {
        const item = doc.createElement('li');
        ui.text(item, 'line', t => ({message: [
          dateInKyiv(row.created_at), row.material_name, row.quantity + ' ' + row.unit,
          t('stockHistory.purchase', { message: money(row.purchase_price) }),
          t('stockHistory.customer', { message: money(row.customer_price) }),
        ].join(' · ')}));
        list.append(item);
      }
      cursor = data.at(-1) || cursor;
      more.hidden = data.length < pageSize;
      ui.text(more, 'more');
      if (list.children.length) ui.clear(status);
      else ui.text(status, 'pricesEmpty');
    } catch (error) {
      if (!valid()) return;
      list.replaceChildren();
      cursor = null;
      if (error?.message) ui.text(status, 'pricesError', t => ({message: error.message === 'Отримано дані іншого об’єкта.'
        ? t('stockHistory.otherSite') : error.message}));
      else ui.text(status, 'pricesFailed');
      more.hidden = false;
      ui.text(more, 'retry');
    } finally {
      if (valid()) more.disabled = false;
    }
  }

  more.onclick = () => void read();
  function refresh() {
    const scope = getContext();
    if (current && current.actor === scope.actor && current.project === scope.project) return;
    reset();
    more.disabled = false;
    if (!scope.actor || !scope.project) return;
    current = scope;
    root.hidden = false;
    void read();
  }
  reset();
  return { refresh, reset };
}
