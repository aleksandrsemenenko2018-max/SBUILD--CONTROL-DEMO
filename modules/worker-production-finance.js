import { localizedUi } from './app-language.js';

const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
const number = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });

export function mountWorkerProductionFinance({ sb, panel, getScope }) {
  const ui = localizedUi(panel.ownerDocument, 'productionLabour');
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('ul');
  const submit = form.querySelector('button');
  let generation = 0;
  let lastScope = '';

  function reset() {
    generation++;
    list.replaceChildren();
    ui.clear(status);
    submit.disabled = false;
  }

  form.oninput = reset;
  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    if (!scope || submit.disabled) return;
    const p_start = form.elements.start.value;
    const p_end = form.elements.end.value;
    reset();
    if (!p_start || !p_end || p_end < p_start) {
      ui.text(status, 'invalid');
      return;
    }
    const request = generation;
    const current = () => {
      const live = getScope();
      return request === generation && panel.open && live?.actor === scope.actor && live.projectId === scope.projectId;
    };
    ui.text(status, 'loading');
    submit.disabled = true;
    try {
      const { data, error } = await sb.rpc('sbuild_worker_production_finance',
        { p_project_id: scope.projectId, p_start, p_end }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data) || data.some(row => row.project_id !== scope.projectId)) throw error || new Error();
      for (const row of data) {
        const item = panel.ownerDocument.createElement('li');
        const quantities = row.production_by_unit.map(({ unit, quantity }) => number.format(quantity) + ' ' + unit);
        ui.text(item, 'line', t => {
          const gross = row.known_gross == null ? t('productionLabour.unknown') : money.format(Number(row.known_gross));
          const detail = [row.full_name, ...quantities, t('productionLabour.reports', { count: row.report_count }), gross];
          if (Number(row.missing_rate_count)) detail.push(t('productionLabour.missing', { count: row.missing_rate_count }));
          return { message: detail.join(' · ') };
        });
        list.append(item);
      }
      if (data.length) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (current()) {
        list.replaceChildren();
        ui.text(status, 'failed');
      }
    } finally {
      if (current()) submit.disabled = false;
    }
  };

  panel.addEventListener('toggle', () => { if (!panel.open) reset(); });
  return {
    clear() {
      reset();
      lastScope = '';
      panel.open = false;
      panel.hidden = true;
    },
    sync() {
      const scope = getScope();
      const key = scope ? scope.actor + ':' + scope.projectId : '';
      if (key !== lastScope) reset();
      lastScope = key;
      panel.hidden = !scope;
      if (!scope) panel.open = false;
    }
  };
}
