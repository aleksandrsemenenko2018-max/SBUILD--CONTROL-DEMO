import { localizedUi, financeAdjustmentErrorKey } from './app-language.js';
import { parseLedgerAmount } from './project-finance-ledger.js';

const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function compareProjectCosts(plannedCents, actual) {
  if (!Number.isSafeInteger(plannedCents) || plannedCents < 0) return null;
  const actualCents = actual == null ? null : Math.round(actual * 100);
  return { plannedCents, differenceCents: Number.isSafeInteger(actualCents) ? plannedCents - actualCents : null };
}

export function mountProjectCostPlan(sb, panel, getScope) {
  const ui = localizedUi(panel.ownerDocument, 'costPlanUi');
  const amountUi = localizedUi(panel.ownerDocument, 'financeAdjustment');
  const form = panel.querySelector('form');
  const input = form.elements.amount;
  const button = form.querySelector('button');
  const status = panel.querySelector('[role="status"]');
  let generation = 0;
  let projectActual = null;
  let draftEdited = false;
  let saving = false;
  let editorScope = null;
  input.addEventListener('input', () => { draftEdited = true; });

  function reset() {
    generation++;
    editorScope = null;
    form.reset();
    draftEdited = false;
    saving = false;
    button.disabled = true;
    ui.clear(status);
    projectActual = null;
  }

  function syncScope() {
    const {project, actor, owner} = getScope();
    const next = owner && project && actor ? JSON.stringify([actor,project]) : null;
    if (editorScope === next) return;
    reset();
    editorScope = next;
  }

  async function show() {
    syncScope();
    const { project, actor, owner } = getScope();
    if (!owner || !project || !actor || !panel.open || saving) return;
    const current = ++generation;
    const sameScope = () => {
      const next = getScope();
      return current === generation && next.owner && next.project === project && next.actor === actor && panel.open;
    };
    button.disabled = true;
    ui.text(status, 'loading');
    try {
      const { data, error } = await sb.from('sbuild_project_cost_plans').select('planned_cents')
        .eq('project_id', project).order('recorded_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
      if (!sameScope()) return;
      if (error) throw error;
      button.disabled = false;
      if (!data) {
        ui.text(status, 'empty');
        return;
      }
      const cents = Number(data.planned_cents);
      const comparison = compareProjectCosts(cents, projectActual);
      if (!comparison) throw new Error('Некоректний бюджет.');
      if (!draftEdited) input.value = (cents / 100).toFixed(2);
      const { differenceCents } = comparison;
      ui.text(status, 'line', t => ({
        message: currency.format(cents / 100),
        name: differenceCents === null ? t('costPlanUi.noActual') :
          t(differenceCents < 0 ? 'costPlanUi.over' : 'costPlanUi.remaining',
            { message: currency.format(Math.abs(differenceCents) / 100) }),
      }));
    } catch {
      if (sameScope()) ui.text(status, 'unavailable');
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
      amountUi.text(status, financeAdjustmentErrorKey(error));
      return;
    }
    const current = ++generation;
    const submitted = input.value;
    saving = true;
    button.disabled = true;
    try {
      const { error } = await sb.from('sbuild_project_cost_plans').insert({ project_id: project, planned_cents: cents });
      if (current !== generation) return;
      if (error) throw error;
      if (input.value === submitted) draftEdited = false;
      saving = false;
      await show();
    } catch {
      if (current === generation) {
        saving = false;
        ui.text(status, 'failed');
        button.disabled = false;
      }
    }
  });

  return { reset, syncScope, update(actual) { syncScope(); projectActual = actual; void show(); } };
}
