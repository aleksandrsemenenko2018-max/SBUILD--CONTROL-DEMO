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

export function mountCashProjection(panel) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('ol');
  const period = panel.querySelector('[data-cash-period]');
  let actor;
  let project;
  const movements = [];

  function reset() {
    movements.length = 0;
    form.reset();
    form.elements.opening.readOnly = false;
    period.value = 'day';
    list.replaceChildren();
    status.textContent = '';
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
      form.elements.opening.readOnly = true;
      form.elements.amount.value = '';
      render(rows);
      status.textContent = 'Локальна чернетка.';
    } catch (error) {
      status.textContent = error instanceof RangeError ? 'Перевірте дату й суму.' : error.message;
    }
  });
  panel.querySelector('[data-clear]').addEventListener('click', reset);
  return {
    setScope(nextActor, nextProject) {
      if (actor === nextActor && project === nextProject) return;
      actor = nextActor;
      project = nextProject;
      panel.hidden = !actor || !project;
      panel.open = false;
      reset();
    },
  };
}
