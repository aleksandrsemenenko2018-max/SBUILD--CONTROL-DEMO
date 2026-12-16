import { projectCashFlow, summarizeCashFlow } from './estimate-finance.js';
import { parseLedgerAmount } from './project-finance-ledger.js';

function openingBalance(raw) {
  const value = raw.trim();
  const unsigned = value.replace(/^-/, '');
  if (/^0(?:[.,]0{1,2})?$/.test(unsigned)) return 0;
  return (value.startsWith('-') ? -1 : 1) * parseLedgerAmount(unsigned);
}

function format(cents) {
  const unsigned = cents < 0n ? -cents : cents;
  return (cents < 0n ? '−' : '') + (unsigned / 100n).toLocaleString('uk-UA') +
    ',' + String(unsigned % 100n).padStart(2, '0') + ' грн';
}

export function mountCashProjection(panel, db) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('ol');
  const movementPanel = panel.querySelector('[data-cash-movements]');
  const movementList = movementPanel.querySelector('ul');
  const period = panel.querySelector('[data-cash-period]');
  const load = panel.querySelector('[data-cash-load]');
  const save = panel.querySelector('[data-cash-save]');
  const compare = panel.querySelector('[data-cash-compare]');
  const compared = panel.querySelector('[data-cash-compare-results]');
  let actor;
  let project;
  let revision = 0;
  let scope = 0;
  let edits = 0;
  let dirty = false;
  let busy = false;
  const movements = [];

  function reset() {
    movements.length = 0;
    form.reset();
    form.elements.opening.readOnly = false;
    period.value = 'day';
    list.replaceChildren();
    movementList.replaceChildren();
    compared?.replaceChildren();
    movementPanel.hidden = true;
    status.textContent = '';
    dirty = false;
    edits++;
  }

  function render(rows) {
    const summary = summarizeCashFlow(openingBalance(form.elements.opening.value), rows, period.value);
    list.replaceChildren(...summary.map(({ date, inflow, outflow, balance, minimumClosing }) => {
      const row = document.createElement('li');
      const shortage = minimumClosing < 0n ? ` · мінімальний залишок ${format(minimumClosing)}` : '';
      row.textContent = `${date} · +${format(inflow)} · −${format(outflow)} · залишок ${format(balance)}${shortage}`;
      return row;
    }));
  }

  function renderMovements() {
    const ticket = scope;
    movementPanel.hidden = movements.length === 0;
    movementList.replaceChildren(...movements.map((movement, index) => {
      const row = document.createElement('li');
      const direction = movement.direction === 'inflow' ? 'Надходження' : 'Витрата';
      const description = [movement.date, direction, format(BigInt(movement.amountCents))].join(' · ');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Вилучити';
      remove.setAttribute('aria-label', 'Вилучити з прогнозу: ' + description + ' · ' + (index + 1));
      remove.onclick = () => {
        if (scope !== ticket || !actor || !project || !row.isConnected || movements[index] !== movement) return;
        movements.splice(index, 1);
        dirty = true;
        edits++;
        compared?.replaceChildren();
        form.elements.opening.readOnly = movements.length > 0;
        render(projectCashFlow(openingBalance(form.elements.opening.value), movements));
        renderMovements();
        const remaining = movementList.querySelectorAll('button');
        (remaining[Math.min(index, remaining.length - 1)] ?? form.elements.date).focus();
        status.textContent = 'Рух вилучено з чернетки. Збережіть прогноз.';
      };
      row.append(description + ' ', remove);
      return row;
    }));
  }

  period.addEventListener('change', () => {
    if (movements.length) render(projectCashFlow(openingBalance(form.elements.opening.value), movements));
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!actor || !project) return;
    try {
      if (movements.length >= 100) throw new Error('У чернетці можна додати до 100 рухів.');
      const movement = {
        date: form.elements.date.value,
        direction: form.elements.direction.value,
        amountCents: parseLedgerAmount(form.elements.amount.value),
      };
      const rows = projectCashFlow(openingBalance(form.elements.opening.value), [...movements, movement]);
      movements.push(movement);
      dirty = true;
      edits++;
      compared?.replaceChildren();
      form.elements.opening.readOnly = true;
      form.elements.amount.value = '';
      render(rows);
      renderMovements();
      status.textContent = 'Локальна чернетка.';
    } catch (error) {
      status.textContent = error instanceof RangeError ? 'Перевірте дату й суму.' : error.message;
    }
  });
  form.elements.opening.addEventListener('input', () => { dirty = true; edits++; compared?.replaceChildren(); });
  panel.querySelector('[data-clear]').addEventListener('click', () => {
    reset();
    dirty = true;
  });

  async function storeDraft(saving) {
    if (!actor || !project || busy) return;
    if (!saving && dirty && !window.confirm('Замінити незбережені зміни збереженим прогнозом?')) return;
    const ticket = scope;
    const edit = edits;
    const current = () => scope === ticket;
    busy = true;
    load.disabled = save.disabled = true;
    try {
      status.textContent = saving ? 'Зберігаємо прогноз…' : 'Відкриваємо прогноз…';
      const { data, error } = saving
        ? await db.rpc('sbuild_save_cash_projection_draft', {
          p_project_id: project,
          p_expected_revision: revision,
          p_opening_cents: openingBalance(form.elements.opening.value),
          p_movements: [...movements],
        })
        : await db.rpc('sbuild_get_cash_projection_draft', { p_project_id: project }, { get: true });
      if (!current()) return;
      if (error?.code === '40001') {
        status.textContent = 'Є новіша версія прогнозу. Відкрийте її перед збереженням.';
        return;
      }
      if (error) throw new Error();
      if (saving) {
        if (!Number.isSafeInteger(data) || data < 1) throw new Error();
        revision = data;
        if (edit === edits) dirty = false;
        status.textContent = dirty ? 'Попередню версію збережено. У чернетці є нові зміни.' : 'Прогноз збережено.';
        return;
      }
      if (edit !== edits) {
        status.textContent = 'Чернетка змінилася під час завантаження. Поточні зміни збережені у формі.';
        return;
      }
      if (data === null) {
        status.textContent = 'Для цього об’єкта ще немає збереженого прогнозу.';
        return;
      }
      if (!Number.isSafeInteger(data.revision) || data.revision < 1 || !Number.isSafeInteger(data.opening_cents)
        || !Array.isArray(data.movements) || data.movements.length > 100) throw new Error();
      const rows = projectCashFlow(data.opening_cents, data.movements);
      reset();
      revision = data.revision;
      form.elements.opening.value = (data.opening_cents / 100).toFixed(2);
      form.elements.opening.readOnly = data.movements.length > 0;
      movements.push(...data.movements);
      render(rows);
      renderMovements();
      status.textContent = 'Збережений прогноз відкрито.';
    } catch {
      if (current()) status.textContent = saving ? 'Не вдалося зберегти прогноз. Перевірте початковий залишок або повторіть.' :
        'Не вдалося відкрити збережений прогноз.';
    } finally {
      if (current()) {
        busy = false;
        load.disabled = save.disabled = false;
      }
    }
  }
  if (compare) compare.onclick = async () => {
    if (!actor || !project || !revision || dirty || busy) {
      status.textContent='Спочатку відкрийте або збережіть прогноз без незбережених змін.';
      return;
    }
    const ticket=scope, latest=revision, edit=edits;
    const current=()=>ticket===scope && latest===revision && edit===edits;
    compare.disabled=true;
    compared.replaceChildren();
    try {
      const {data,error}=await db.rpc('sbuild_compare_cash_projection_to_actual',{
        p_project_id:project,p_revision:revision,
      });
      if (!current()) return;
      if (error?.code==='40001') {
        status.textContent='Версія прогнозу змінилася, відкрийте її повторно.';
        return;
      }
      if (error || !Array.isArray(data)) throw Error();
      for (const result of data) {
        const row=movements[result.line_number-1];
        if (!row || result.forecast_date!==row.date || result.direction!==row.direction ||
           result.amount_cents!==String(row.amountCents) || !['single','unmatched','ambiguous'].includes(result.status))
          throw Error();
        const item=document.createElement('li');
        const summary=result.status==='single'?'Один точний збіг':result.status==='ambiguous'?'Кілька можливих збігів':'Точного збігу немає';
        item.textContent=result.forecast_date+' · '+format(BigInt(result.amount_cents))+' · '+summary;
        compared.append(item);
      }
      status.textContent='Порівняння за датою, сумою і напрямом не змінює фактичний журнал.';
    } catch { if (current()) { compared.replaceChildren(); status.textContent='Не вдалося порівняти прогноз із журналом.'; } }
    finally { compare.disabled=false; }
  };
  load.onclick = () => void storeDraft(false);
  save.onclick = () => void storeDraft(true);
  return {
    setScope(nextActor, nextProject) {
      if (actor === nextActor && project === nextProject) return;
      actor = nextActor;
      project = nextProject;
      scope++;
      revision = 0;
      busy = false;
      load.disabled = save.disabled = false;
      panel.hidden = !actor || !project;
      panel.open = false;
      reset();
    },
  };
}
