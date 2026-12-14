const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function mountBrigadeFinance({ sb, panel, getScope }) {
  const form = panel.querySelector('form');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  const button = form.querySelector('button');
  let revision = 0;
  let previous;

  function clear() {
    revision++;
    list.replaceChildren();
    status.textContent = '';
    button.disabled = false;
  }

  form.oninput = clear;
  panel.addEventListener('toggle', () => { if (!panel.open) clear(); });
  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    if (!scope || !panel.open || button.disabled) return;
    const first = form.elements.first.value;
    const last = form.elements.last.value;
    clear();
    const monday = value => new Date(value + 'T12:00:00Z').getUTCDay() === 1;
    if (!monday(first) || !monday(last) || last < first) {
      status.textContent = 'Оберіть понеділки першого і останнього тижня.';
      return;
    }
    const request = revision;
    const current = () => {
      const active = getScope();
      return request === revision && panel.open && active?.actor === scope.actor && active.projectId === scope.projectId;
    };
    button.disabled = true;
    try {
      const { data, error } = await sb.rpc('sbuild_brigade_finance',
        { p_project_id: scope.projectId, p_first_week: first, p_last_week: last }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      for (const row of data) {
        const item = panel.ownerDocument.createElement('li');
        const approved = row.approved_kopecks != null;
        const amount = approved ? row.approved_kopecks : row.pending_kopecks;
        const production = row.production_totals?.map(entry => entry.quantity + ' ' + entry.unit).join(' · ');
        item.textContent = [row.team_name, row.week_start, approved ? 'Погоджено' : 'На погодженні',
          money.format(Number(amount) / 100), production].filter(Boolean).join(' · ');
        list.append(item);
      }
      status.textContent = data.length ? '' : 'За вибрані тижні розподілів немає.';
    } catch {
      if (current()) {
        list.replaceChildren();
        status.textContent = 'Не вдалося завантажити аналітику.';
      }
    } finally {
      if (current()) button.disabled = false;
    }
  };

  return {
    sync() {
      const scope = getScope();
      const key = scope ? JSON.stringify([scope.actor, scope.projectId]) : null;
      if (key !== previous) clear();
      previous = key;
      panel.hidden = !scope;
      if (!scope) panel.open = false;
    },
    reset() {
      previous = undefined;
      panel.open = false;
      panel.hidden = true;
      clear();
    }
  };
}
