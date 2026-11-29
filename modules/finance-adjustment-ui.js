import { previewFinanceAdjustment } from './finance-adjustment-preview.js';

const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function mountFinanceAdjustment(panel) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const methodFields = [...form.querySelectorAll('[data-finance-method]')];
  let actor = null;
  let project = null;

  function syncFields() {
    for (const field of methodFields) {
      field.hidden = field.dataset.financeMethod !== form.elements.method.value;
      const input = field.querySelector('input');
      input.disabled = field.hidden;
      input.required = !field.hidden;
    }
  }

  function setScope(nextActor, nextProject) {
    if (actor === nextActor && project === nextProject) return;
    actor = nextActor;
    project = nextProject;
    panel.hidden = !actor || !project;
    panel.open = false;
    form.reset();
    status.textContent = '';
    syncFields();
  }

  form.addEventListener('input', () => {
    syncFields();
    status.textContent = '';
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (panel.hidden || !actor || !project) return;
    try {
      const draft = previewFinanceAdjustment(Object.fromEntries(new FormData(form)));
      status.textContent = 'Вплив на витрати: ' + currency.format(Number(draft.costImpactCents) / 100) +
        '. Чернетка потребує погодження директора.';
    } catch (error) {
      status.textContent = error.message;
    }
  });
  syncFields();
  return { setScope };
}
