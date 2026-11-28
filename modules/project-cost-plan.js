import { parseLedgerAmount } from './project-finance-ledger.js';

const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function compareProjectCosts(plannedCents, actual) {
  if (!Number.isSafeInteger(plannedCents) || plannedCents < 0) return null;
  const actualCents = actual == null ? null : Math.round(actual * 100);
  return { plannedCents, differenceCents: Number.isSafeInteger(actualCents) ? plannedCents - actualCents : null };
}

export function mountProjectCostPlan(sb, panel, getScope) {
  const form = panel.querySelector('form');
  const input = form.elements.amount;
  const button = form.querySelector('button');
  const status = panel.querySelector('[role="status"]');
  let generation = 0;
  let projectActual = null;

  function reset() {
    generation++;
    form.reset();
    button.disabled = true;
    status.textContent = '';
    projectActual = null;
  }

  async function show() {
    const { project, actor, owner } = getScope();
    if (!owner || !project || !actor || !panel.open) return;
    const current = ++generation;
    button.disabled = true;
    status.textContent = 'Завантаження бюджету…';
    try {
      const { data, error } = await sb.from('sbuild_project_cost_plans').select('planned_cents')
        .eq('project_id', project).order('recorded_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
      if (current !== generation) return;
      if (error) throw error;
      button.disabled = false;
      if (!data) {
        status.textContent = 'Бюджет об’єкта ще не встановлено.';
        return;
      }
      const cents = Number(data.planned_cents);
      const comparison = compareProjectCosts(cents, projectActual);
      if (!comparison) throw new Error('Некоректний бюджет.');
      input.value = (cents / 100).toFixed(2);
      const { differenceCents } = comparison;
      status.textContent = 'План: ' + currency.format(cents / 100) + ' · ' +
        (differenceCents === null ? 'Фактична собівартість недоступна.' :
          (differenceCents < 0 ? 'Перевитрата: ' : 'Залишок: ') + currency.format(Math.abs(differenceCents) / 100));
    } catch {
      if (current === generation) status.textContent = 'Бюджет об’єкта недоступний.';
    }
  }

  panel.addEventListener('toggle', () => { if (panel.open) void show(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const { project, actor, owner } = getScope();
    if (!owner || !project || !actor || button.disabled) return;
    let cents;
    try {
      const value = input.value.trim();
      cents = /^0(?:[.,]0{1,2})?$/.test(value) ? 0 : parseLedgerAmount(value);
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    const current = ++generation;
    button.disabled = true;
    try {
      const { error } = await sb.from('sbuild_project_cost_plans').insert({ project_id: project, planned_cents: cents });
      if (current !== generation) return;
      if (error) throw error;
      await show();
    } catch {
      if (current === generation) {
        status.textContent = 'Не вдалося записати бюджет.';
        button.disabled = false;
      }
    }
  });

  return { reset, update(actual) { projectActual = actual; void show(); } };
}
