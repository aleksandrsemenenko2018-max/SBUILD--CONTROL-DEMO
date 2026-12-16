import { mountPayrollCorrectionJournal } from './payroll-correction-ui.js';

const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
const labels = {
  pending: 'Очікує перевірки', reviewed: 'Перевірено бухгалтером', returned: 'Повернено',
  approved: 'Погоджено', paid: 'Виплату зафіксовано',
};

export function mountPayrollReview(supabase, panel, getScope) {
  const rosterForm = panel.querySelector('form');
  const status = panel.querySelector(':scope > [role=status]');
  const rows = panel.querySelector('[data-payroll-review-rows]');
  let revision = 0;
  let busy = false;
  let sheetScope = null;
  let loadingScope = null;

  const params = scope => ({ p_project_id: scope.project, p_week_start: scope.week });
  const current = scope => {
    const now = getScope();
    return now.active && now.actor === scope.actor && now.project === scope.project && now.week === scope.week;
  };

  const journal = mountPayrollCorrectionJournal(supabase, panel, current);

  function reset() {
    revision++;
    busy = false;
    sheetScope = null;
    loadingScope = null;
    journal.reset();
    panel.open = false;
    rosterForm.hidden = true;
    rosterForm.elements.member.replaceChildren();
    rows.replaceChildren();
    status.textContent = '';
  }

  async function load() {
    const scope = getScope();
    if (busy || !scope.active || !scope.project || !scope.week) return;
    const generation = ++revision;
    loadingScope = scope;
    sheetScope = null;
    journal.reset();
    rosterForm.hidden = true;
    rows.replaceChildren();
    status.textContent = 'Завантажуємо відомість…';
    try {
      const { data, error } = await supabase.rpc('sbuild_payroll_review_sheet', params(scope));
      if (generation !== revision || !current(scope)) return;
      if (error || !data) {
        status.textContent = 'Відомість недоступна для цієї ролі або тижня.';
        return;
      }
      if (data.duty === 'director') {
        const roster = await supabase.rpc('sbuild_payroll_project_roster', { p_project_id: scope.project });
        if (generation !== revision || !current(scope)) return;
        rosterForm.elements.member.replaceChildren(new Option('Оберіть учасника', ''),
          ...(roster.data ?? []).map(person => new Option(
            person.full_name + (person.duty ? ' · ' + (person.duty === 'accountant' ? 'бухгалтер' : 'погоджує') : ''),
            person.user_id,
          )));
        rosterForm.hidden = !!roster.error;
      }
      sheetScope = scope;
      journal.enable(scope);
      rows.replaceChildren(...data.items.map(item => render(item, data.duty)));
      status.textContent = data.items.length ? '' : 'За цей тиждень немає рядків.';
    } catch {
      if (generation === revision && current(scope)) status.textContent = 'Не вдалося завантажити відомість.';
    } finally {
      if (generation === revision) loadingScope = null;
    }
  }

  async function save(operation, payload, scope) {
    if (busy || !current(scope)) return;
    const generation = revision;
    busy = true;
    try {
      const { error } = await supabase.rpc(operation, payload);
      if (generation !== revision || !current(scope)) return;
      if (error) {
        status.textContent = 'Зміни не підтверджено. Оновіть відомість і перевірте права та стан.';
        return;
      }
    } catch {
      if (generation === revision && current(scope)) status.textContent = 'Не вдалося підтвердити дію.';
      return;
    } finally {
      if (generation === revision) busy = false;
    }
    await load();
  }

  function render(item, duty) {
    const section = document.createElement('article');
    const heading = document.createElement('strong');
    heading.textContent = [item.full_name, money.format(item.earned_amount), labels[item.state]].join(' · ');
    section.append(heading);
    const decisions = [];
    const payable = Number(item.earned_amount);
    const changed = ['reviewed', 'approved'].includes(item.state)
      && item.reviewed_amount != null && Number(item.reviewed_amount) !== payable;
    if (duty === 'accountant' && (['pending', 'returned'].includes(item.state) || changed)
      && payable > 0 && Number(item.missing_rate_count) === 0) {
      decisions.push(['account_review', changed ? 'Повторно перевірити' : 'Підтвердити перевірку']);
    }
    if (['director', 'approver'].includes(duty) && ['reviewed', 'approved'].includes(item.state)
      && item.reviewed_by !== sheetScope.actor && item.worker_id !== sheetScope.actor) {
      if (item.state === 'reviewed') decisions.push(['approve', 'Погодити']);
      decisions.push(['return', 'Повернути бухгалтеру']);
    }
    if (!decisions.length) return section;
    const form = document.createElement('form');
    const note = document.createElement('input');
    note.maxLength = 1000;
    note.required = true;
    note.placeholder = 'Примітка';
    note.setAttribute('aria-label', 'Примітка до рішення');
    form.append(note);
    for (const [decision, label] of decisions) {
      const button = document.createElement('button');
      button.value = decision;
      button.textContent = label;
      form.append(button);
    }
    const scope = sheetScope;
    form.onsubmit = event => {
      event.preventDefault();
      const decision = event.submitter?.value;
      if (!decision) return;
      save('sbuild_review_weekly_payroll', {
        ...params(scope), p_worker_id: item.worker_id, p_expected_revision: item.revision,
        p_decision: decision, p_note: note.value.trim() || null,
      }, scope);
    };
    section.append(form);
    return section;
  }

  rosterForm.onsubmit = event => {
    event.preventDefault();
    const scope = sheetScope;
    if (!scope) return;
    save('sbuild_set_payroll_project_access', {
      p_project_id: scope.project, p_user_id: rosterForm.elements.member.value,
      p_duty: rosterForm.elements.duty.value || null,
    }, scope);
  };
  function refreshIfOpen() {
    if (!panel.open) return;
    // The parent may emit a delayed refresh for the same selection. Do not close
    // an open corrections journal or discard its input for that duplicate event.
    if ((loadingScope && current(loadingScope)) || (sheetScope && current(sheetScope))) return;
    if (!getScope().active || !getScope().project || !getScope().week) { reset(); return; }
    load();
  }
  panel.ontoggle = () => { if (panel.open) load(); };
  panel.querySelector('[data-payroll-review-refresh]').onclick = load;
  return { reset, refreshIfOpen };
}
