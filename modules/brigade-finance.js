import { localizedUi } from './app-language.js';

const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function mountBrigadeFinance({ sb, panel, getScope }) {
  const ui = localizedUi(panel.ownerDocument, 'brigadeAnalytics');
  const form = panel.querySelector('form');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  const button = form.querySelector('button');
  let revision = 0;
  let previous;

  function clear() {
    revision++;
    list.replaceChildren();
    ui.clear(status);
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
      ui.text(status, 'invalid');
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
        ui.text(item, 'line', t => ({message: [row.team_name, row.week_start, t(approved ? 'brigadeAnalytics.approved' : 'brigadeAnalytics.pending'),
          money.format(Number(amount) / 100), production].filter(Boolean).join(' · ')}));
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
