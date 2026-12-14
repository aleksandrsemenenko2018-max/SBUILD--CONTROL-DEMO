const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
const number = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });

export function mountWorkerProductionFinance({ sb, panel, getScope }) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('ul');
  const submit = form.querySelector('button');
  let generation = 0;
  let lastScope = '';

  function reset() {
    generation++;
    list.replaceChildren();
    status.textContent = '';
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
      status.textContent = 'Оберіть початок і кінець періоду.';
      return;
    }
    const request = generation;
    const current = () => {
      const live = getScope();
      return request === generation && panel.open && live?.actor === scope.actor && live.projectId === scope.projectId;
    };
    status.textContent = 'Завантажуємо виробіток…';
    submit.disabled = true;
    try {
      const { data, error } = await sb.rpc('sbuild_worker_production_finance',
        { p_project_id: scope.projectId, p_start, p_end }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data) || data.some(row => row.project_id !== scope.projectId)) throw error || new Error();
      for (const row of data) {
        const item = panel.ownerDocument.createElement('li');
        const gross = row.known_gross == null ? 'Суму не визначено' : money.format(Number(row.known_gross));
        const quantities = row.production_by_unit.map(({ unit, quantity }) => number.format(quantity) + ' ' + unit);
        const detail = [row.full_name, ...quantities, 'Звітів: ' + row.report_count, gross];
        if (Number(row.missing_rate_count)) detail.push('Без ставки: ' + row.missing_rate_count);
        item.textContent = detail.join(' · ');
        list.append(item);
      }
      status.textContent = data.length ? '' : 'За цей період затвердженого виробітку немає.';
    } catch {
      if (current()) {
        list.replaceChildren();
        status.textContent = 'Не вдалося завантажити виробіток. Спробуйте ще раз.';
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
