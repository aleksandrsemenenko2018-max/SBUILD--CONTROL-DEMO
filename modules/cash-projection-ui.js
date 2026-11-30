import { projectCashFlow } from './estimate-finance.js';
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
  let actor;
  let project;
  const movements = [];

  function reset() {
    movements.length = 0;
    form.reset();
    form.elements.opening.readOnly = false;
    list.replaceChildren();
    status.textContent = '';
  }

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
      list.replaceChildren(...rows.map(({ date, inflow, outflow, balance }) => {
        const row = document.createElement('li');
        row.textContent = `${date} · +${format(inflow)} · −${format(outflow)} · залишок ${format(balance)}`;
        return row;
      }));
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
