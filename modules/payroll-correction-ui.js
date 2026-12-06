const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
const time = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Kyiv' });
const states = { proposed: 'Очікує рішення', approved: 'Погоджено', rejected: 'Відхилено' };

function parseKopecks(value) {
  const parts = /^([+-]?)(\d{1,13})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!parts) return null;
  const [, sign, hryvnias, fraction = ''] = parts;
  const amount = Number(hryvnias) * 100 + Number(fraction.padEnd(2, '0'));
  return amount > 0 && amount <= 100000000000000 ? (sign === '-' ? -amount : amount) : null;
}

function field(form, title, attributes) {
  const label = document.createElement('label');
  label.textContent = title;
  const input = document.createElement('input');
  Object.assign(input, attributes, { required: true });
  label.append(input);
  form.append(label);
  return input;
}

function button(form, title, value) {
  const element = document.createElement('button');
  element.type = 'submit';
  element.textContent = title;
  element.value = value;
  form.append(element);
}

export function mountPayrollCorrectionJournal(supabase, panel, current) {
  const toggle = panel.querySelector('[data-payroll-correction-open]');
  const section = panel.querySelector('[data-payroll-correction-journal]');
  const refresh = section.querySelector('[data-payroll-correction-refresh]');
  const status = section.querySelector('[role=status]');
  const rows = section.querySelector('[data-payroll-correction-rows]');
  let scope;
  let generation = 0;
  let busy = false;
  const pendingByPayout = new Map();

  function reset() {
    generation++;
    scope = null;
    busy = false;
    pendingByPayout.clear();
    toggle.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    section.hidden = true;
    rows.replaceChildren();
    status.textContent = '';
  }

  function enable(nextScope) {
    scope = nextScope;
    toggle.hidden = false;
  }

  function canAccess(expected) {
    return scope === expected && expected && !section.hidden && current(expected);
  }

  async function load() {
    const expected = scope;
    if (busy || !canAccess(expected)) return;
    const request = ++generation;
    status.textContent = 'Завантажуємо журнал…';
    rows.replaceChildren();
    try {
      const { data, error } = await supabase.rpc('sbuild_payroll_correction_journal', {
        p_project_id: expected.project, p_week_start: expected.week,
      });
      if (request !== generation || !canAccess(expected)) return;
      if (error || !Array.isArray(data?.items)) {
        status.textContent = 'Журнал недоступний для цієї ролі або тижня.';
        return;
      }
      rows.replaceChildren(...data.items.map(item => render(item, data.duty, expected)));
      status.textContent = data.items.length ? '' : 'За цей тиждень немає зафіксованих виплат.';
    } catch {
      if (request === generation && canAccess(expected)) status.textContent = 'Не вдалося завантажити журнал.';
    }
  }

  async function save(operation, payload, expected, view, onSaved) {
    if (busy || !canAccess(expected) || view !== generation) return;
    const request = generation;
    busy = true;
    status.textContent = 'Зберігаємо рішення…';
    try {
      const { error } = await supabase.rpc(operation, { p_project_id: expected.project, ...payload });
      if (request !== generation || !canAccess(expected)) return;
      if (error) {
        status.textContent = 'Дію не підтверджено. Перевірте стан журналу.';
        return;
      }
      onSaved?.();
    } catch {
      if (request === generation && canAccess(expected)) status.textContent = 'Не вдалося підтвердити дію.';
      return;
    } finally {
      if (request === generation) busy = false;
    }
    await load();
  }

  function render(item, duty, expected) {
    const article = document.createElement('article');
    const heading = document.createElement('h4');
    heading.textContent = item.full_name;
    const totals = document.createElement('p');
    const format = cents => money.format(Number(cents) / 100);
    totals.textContent = 'Зафіксована сума · ' + format(item.paid_amount_cents) +
      ' · Погоджені коригування · ' + format(item.adjustment_cents) +
      ' · Скоригований підсумок · ' + format(item.net_cents);
    article.append(heading, totals);
    const view = generation;
    const history = document.createElement('ul');
    for (const correction of item.history) {
      const row = document.createElement('li');
      const description = document.createElement('p');
      const timestamp = new Date(correction.decided_at ?? correction.created_at);
      description.textContent = [Number.isNaN(+timestamp) ? '' : time.format(timestamp),
        format(correction.delta_cents), states[correction.state], correction.reason,
        correction.decision_note].filter(Boolean).join(' · ');
      row.append(description);
      if (['director', 'approver'].includes(duty) && correction.state === 'proposed'
        && correction.proposed_by !== expected.actor && item.worker_id !== expected.actor) {
        const form = document.createElement('form');
        const note = field(form, 'Примітка до коригування', { maxLength: 1000 });
        button(form, 'Погодити коригування', 'approve');
        button(form, 'Відхилити коригування', 'reject');
        form.onsubmit = event => {
          event.preventDefault();
          const decision = event.submitter?.value;
          if (!decision || !note.value.trim()) return;
          save('sbuild_decide_payroll_correction', {
            p_correction_id: correction.id, p_expected_revision: correction.revision,
            p_approve: decision === 'approve', p_note: note.value.trim(),
          }, expected, view);
        };
        row.append(form);
      }
      history.append(row);
    }
    if (item.history.length) article.append(history);
    if (duty === 'accountant' && item.worker_id !== expected.actor) {
      const form = document.createElement('form');
      const amount = field(form, 'Зміна суми зі знаком, грн', { inputMode: 'decimal', maxLength: 17 });
      const note = field(form, 'Підстава коригування', { maxLength: 1000 });
      button(form, 'Подати коригування', 'propose');
      form.onsubmit = event => {
        event.preventDefault();
        if (busy || !canAccess(expected) || view !== generation) return;
        const delta = parseKopecks(amount.value);
        const reason = note.value.trim();
        if (delta === null || !reason) {
          status.textContent = 'Вкажіть ненульову суму з точністю до копійки та підставу.';
          return;
        }
        let pending = pendingByPayout.get(item.payout_id);
        if (!pending || pending.delta !== delta || pending.reason !== reason) {
          pending = { delta, reason, id: crypto.randomUUID() };
          pendingByPayout.set(item.payout_id, pending);
        }
        save('sbuild_propose_payroll_correction', {
          p_payout_id: item.payout_id, p_correction_id: pending.id,
          p_delta_cents: delta, p_note: reason,
        }, expected, view, () => pendingByPayout.delete(item.payout_id));
      };
      article.append(form);
    }
    return article;
  }

  toggle.onclick = () => {
    // Keep an in-flight write attached to this journal until it resolves.
    if (busy || !scope || !current(scope)) return;
    section.hidden = !section.hidden;
    toggle.setAttribute('aria-expanded', String(!section.hidden));
    if (section.hidden) {
      generation++;
      status.textContent = '';
      rows.replaceChildren();
    } else {
      load();
    }
  };
  refresh.onclick = load;
  return { reset, enable };
}
