import { previewFinanceAdjustment } from './finance-adjustment-preview.js';

const stateLabels = { draft: 'Чернетка', returned: 'Повернено', approved: 'Погоджено', retired: 'Архів' };
const kindLabels = { tax: 'Податок', withholding: 'Утримання', compensation: 'Компенсація' };

function decimal(cents) {
  if (cents == null) return '';
  const value = BigInt(cents);
  return String(value / 100n) + ',' + String(value % 100n).padStart(2, '0');
}

export function mountFinanceRules(supabase, panel) {
  const form = panel.querySelector('form');
  const list = panel.querySelector('[data-finance-rules]');
  const status = panel.querySelector('[role=status]');
  let scope = {};
  let edit;
  let busy = false;
  let generation = 0;

  function sync() {
    for (const label of form.querySelectorAll('[data-rule-method]')) {
      label.hidden = label.dataset.ruleMethod !== form.elements.method.value;
      label.querySelector('input').disabled = label.hidden;
    }
  }

  function newRule() {
    edit = null;
    form.reset();
    sync();
  }

  async function refresh() {
    if (!scope.actor || !scope.project || busy) return;
    const version = ++generation;
    status.textContent = 'Завантажуємо правила…';
    list.replaceChildren();
    try {
      const { data, error } = await supabase.from('sbuild_finance_adjustment_rules')
        .select('id,kind,direction,method,basis_description,source_reference,basis_cents,rate_percent,fixed_cents,amount_cents,status,revision')
        .eq('project_id', scope.project).order('created_at', { ascending: false }).limit(100);
      if (version !== generation) return;
      if (error) throw error;
      list.replaceChildren(...data.map(render));
      status.textContent = data.length ? '' : 'Збережених правил немає.';
    } catch {
      if (version === generation) status.textContent = 'Правила недоступні. Перевірте стан сервера.';
    }
  }

  async function write(operation, payload, done) {
    if (busy || !scope.actor || !scope.project) return;
    const version = generation;
    busy = true;
    try {
      const { error } = await supabase.rpc(operation, payload);
      if (version !== generation) return;
      if (error) throw error;
      done?.();
    } catch {
      if (version === generation) status.textContent = 'Зміни не підтверджено. Оновіть правила й повторіть дію.';
      return;
    } finally {
      if (version === generation) busy = false;
    }
    await refresh();
  }

  function render(rule) {
    const item = document.createElement('article');
    const heading = document.createElement('strong');
    heading.textContent = [kindLabels[rule.kind], rule.basis_description, decimal(rule.amount_cents) + ' грн', stateLabels[rule.status]].join(' · ');
    item.append(heading);
    if (['draft', 'returned'].includes(rule.status)) {
      const update = document.createElement('button');
      update.type = 'button';
      update.textContent = 'Редагувати правило';
      update.onclick = () => {
        edit = { id: rule.id, revision: rule.revision };
        const values = {
          kind: rule.kind, direction: rule.direction, method: rule.method, basisDescription: rule.basis_description,
          sourceReference: rule.source_reference, basisAmount: decimal(rule.basis_cents),
          ratePercent: rule.rate_percent ?? '', fixedAmount: decimal(rule.fixed_cents),
        };
        for (const [key, value] of Object.entries(values)) form.elements[key].value = value;
        sync();
        form.elements.basisDescription.focus();
      };
      item.append(update);
    }

    const actions = { draft: [['approve', 'Погодити'], ['return', 'Повернути']], approved: [['retire', 'Архівувати']] }[rule.status];
    if (!actions) return item;
    const action = document.createElement('form');
    const note = document.createElement('input');
    note.required = true;
    note.maxLength = 500;
    note.setAttribute('aria-label', 'Причина рішення');
    action.append(note);
    for (const [value, label] of actions) {
      const button = document.createElement('button');
      button.value = value;
      button.textContent = label;
      action.append(button);
    }
    action.onsubmit = event => {
      event.preventDefault();
      const decision = event.submitter?.value;
      if (!decision) return;
      const payload = { p_rule_id: rule.id, p_expected_revision: rule.revision, p_note: note.value.trim() };
      if (decision === 'retire') write('sbuild_retire_finance_adjustment_rule', payload);
      else write('sbuild_review_finance_adjustment_rule', { ...payload, p_approved: decision === 'approve' });
    };
    item.append(action);
    return item;
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (busy || !scope.actor || !scope.project) return;
    try {
      const input = Object.fromEntries(new FormData(form));
      if (input.kind === 'withholding' && input.direction !== 'payout_decrease') {
        throw new Error('Утримання має зменшувати виплату.');
      }
      const preview = previewFinanceAdjustment({ ...input, direction: input.direction.replace('payout_', 'cost_') });
      edit ??= { id: crypto.randomUUID(), revision: 0 };
      write('sbuild_save_finance_adjustment_rule', {
        p_rule_id: edit.id, p_expected_revision: edit.revision, p_project_id: scope.project,
        p_kind: input.kind, p_direction: input.direction, p_method: input.method,
        p_basis_description: preview.basisDescription, p_source_reference: preview.sourceReference,
        p_basis_cents: preview.basisCents, p_rate_percent: preview.ratePercent,
        p_fixed_cents: input.method === 'fixed' ? preview.amountCents : null,
      }, newRule);
    } catch (error) {
      status.textContent = error.message;
    }
  };
  form.elements.method.onchange = sync;
  panel.querySelector('[data-new-rule]').onclick = newRule;
  panel.ontoggle = () => { if (panel.open) refresh(); };
  sync();

  return {
    setScope(actor, project) {
      if (scope.actor === actor && scope.project === project) return;
      scope = { actor, project };
      generation++;
      busy = false;
      panel.open = false;
      panel.hidden = !actor || !project;
      newRule();
      list.replaceChildren();
      status.textContent = '';
    },
  };
}
