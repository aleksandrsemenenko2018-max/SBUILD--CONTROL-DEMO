import { localizedUi } from './app-language.js';
import { parseLedgerAmount } from './project-finance-ledger.js';

const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function mountTransportForecast({ sb, panel, getScope }) {
  const ui = localizedUi(panel.ownerDocument, 'transportAnalytics');
  const add = panel.querySelector('[data-forecast-form]');
  const match = panel.querySelector('[data-forecast-match]');
  const result = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  const attempts = new Map();
  let generation = 0;
  let scopeKey = '';
  const key = scope => scope ? JSON.stringify([scope.actor, scope.projectId]) : '';
  const current = (request, scope) => request === generation && panel.open && key(getScope()) === key(scope);

  function clear() {
    generation++;
    result.replaceChildren();
    match.elements.forecast.replaceChildren();
    match.elements.actual.replaceChildren();
    match.hidden = true;
    ui.clear(status);
  }

  async function refresh() {
    clear();
    const request = generation;
    const scope = getScope();
    if (!scope || !panel.open) return;
    ui.text(status, 'loading');
    try {
      const [forecastResult, actualResult] = await Promise.allSettled([
        sb.from('sbuild_project_transport_reconciliation').select('id,planned_on,description,planned_cents,actual_cents,remaining_cents')
          .eq('project_id', scope.projectId).order('planned_on', { ascending: false }).limit(100),
        sb.from('sbuild_project_finance_history').select('id,occurred_on,description,amount_cents')
          .eq('project_id', scope.projectId).eq('kind', 'transport_expense').eq('reversed', false)
          .order('occurred_on', { ascending: false }).limit(100)
      ]);
      if (!current(request, scope)) return;
      const forecasts = forecastResult.status === 'fulfilled' ? forecastResult.value : null;
      const actuals = actualResult.status === 'fulfilled' ? actualResult.value : null;
      if (!forecasts || forecasts.error || !Array.isArray(forecasts.data)) throw new Error();
      if (!actuals || actuals.error || !Array.isArray(actuals.data)) {
        if (forecasts.data.some(row => typeof row?.planned_cents !== 'string' || !/^\d+$/.test(row.planned_cents))) throw new Error();
        for (const row of forecasts.data) {
          const item = panel.ownerDocument.createElement('li');
          ui.text(item, 'forecastOnly', { date: row.planned_on, name: row.description,
            start: money.format(Number(row.planned_cents) / 100) });
          result.append(item);
        }
        ui.text(status, 'actualUnavailable');
        return;
      }
      for (const row of forecasts.data) {
        const item = panel.ownerDocument.createElement('li');
        ui.text(item, 'item', {
          date: row.planned_on, name: row.description, start: money.format(Number(row.planned_cents) / 100),
          end: money.format(Number(row.actual_cents) / 100), message: money.format(Number(row.remaining_cents) / 100),
        });
        result.append(item);
        match.elements.forecast.add(new Option(row.planned_on + ' · ' + row.description, row.id));
      }
      for (const row of actuals.data) {
        match.elements.actual.add(new Option(row.occurred_on + ' · ' + row.description +
          ' · ' + money.format(Number(row.amount_cents) / 100), row.id));
      }
      match.hidden = !match.elements.forecast.length || !match.elements.actual.length;
      if (result.childElementCount) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (current(request, scope)) ui.text(status, 'unavailable');
    }
  }

  function submit(form, action) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const scope = getScope();
      const request = generation;
      const button = event.submitter;
      if (!scope || !current(request, scope) || !button || button.disabled) return;
      button.disabled = true;
      try {
        await action(scope);
        if (current(request, scope)) {
          form.reset();
          await refresh();
        }
      } catch {
        if (current(request, scope)) ui.text(status, 'unconfirmed');
      } finally {
        button.disabled = false;
      }
    });
  }

  submit(add, async scope => {
    const payload = {
      p_project_id: scope.projectId,
      p_planned_on: add.elements.date.value,
      p_amount_cents: parseLedgerAmount(add.elements.amount.value),
      p_description: add.elements.description.value.trim()
    };
    if (!payload.p_description || !payload.p_planned_on) throw new Error();
    const signature = JSON.stringify([scope.actor, payload]);
    if (!attempts.has(signature)) attempts.set(signature, crypto.randomUUID());
    const { error } = await sb.rpc('sbuild_confirm_transport_forecast', { ...payload, p_id: attempts.get(signature) });
    if (error) throw error;
    attempts.delete(signature);
  });
  submit(match, async () => {
    const { error } = await sb.rpc('sbuild_match_transport_forecast', {
      p_forecast_id: match.elements.forecast.value, p_ledger_id: match.elements.actual.value
    });
    if (error) throw error;
  });

  panel.addEventListener('toggle', refresh);
  return {
    sync() {
      const scope = getScope();
      if (key(scope) === scopeKey) return;
      attempts.clear();
      scopeKey = key(scope);
      panel.hidden = !scope;
      if (!scope) panel.open = false;
      add.reset();
      void refresh();
    },
    reset() {
      attempts.clear();
      scopeKey = '';
      panel.open = false;
      panel.hidden = true;
      add.reset();
      clear();
    }
  };
}
