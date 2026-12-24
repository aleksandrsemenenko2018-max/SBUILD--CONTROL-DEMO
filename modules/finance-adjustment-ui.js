import { localizedUi, financeAdjustmentErrorKey } from './app-language.js';
import { previewFinanceAdjustment } from './finance-adjustment-preview.js';

const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function mountFinanceAdjustment(panel) {
  const ui = localizedUi(panel.ownerDocument, 'financeAdjustment');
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
    ui.clear(status);
    syncFields();
  }

  form.addEventListener('input', () => {
    syncFields();
    ui.clear(status);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (panel.hidden || !actor || !project) return;
    try {
      const draft = previewFinanceAdjustment(Object.fromEntries(new FormData(form)));
      ui.text(status, 'result', { message: currency.format(Number(draft.costImpactCents) / 100) });
    } catch (error) {
      ui.text(status, financeAdjustmentErrorKey(error));
    }
  });
  syncFields();
  return { setScope };
}
