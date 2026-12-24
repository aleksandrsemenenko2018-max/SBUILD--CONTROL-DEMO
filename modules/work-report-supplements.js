import { localizedUi } from './app-language.js';

const reportId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function mountWorkReportSupplement(row, report, { sb, canSubmit, units, refresh }) {
  const ui = localizedUi(document, 'workSupplementUi');
  const panel = document.createElement('details');
  const summary = document.createElement('summary');
  ui.text(summary, 'title');
  const form = document.createElement('form');
  const description = document.createElement('input');
  description.maxLength = 150;
  const quantity = document.createElement('input');
  quantity.type = 'number';
  quantity.min = '0.001';
  quantity.step = '0.001';
  const unit = document.createElement('select');
  unit.append(...units.map(entry => new Option(entry, entry)));
  unit.value = report.unit;
  for (const [name, field] of [['description', description], ['quantity', quantity], ['unit', unit]]) {
    const label = document.createElement('label');
    const caption = document.createElement('span');
    ui.text(caption, name);
    field.required = true;
    label.append(caption, field);
    form.append(label);
  }
  const submit = document.createElement('button');
  ui.text(submit, 'submit');
  const feedback = document.createElement('p');
  feedback.setAttribute('role', 'status');
  form.append(submit, feedback);
  panel.append(summary, form);
  row.append(panel);
  let operation;
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || !canSubmit()) return;
    const details = {
      p_source_report_id: report.id, p_description: description.value.trim(),
      p_unit: unit.value, p_quantity: quantity.valueAsNumber,
    };
    const key = JSON.stringify(details);
    if (operation?.key !== key) operation = { key, id: crypto.randomUUID() };
    submit.disabled = true;
    ui.text(feedback, 'pending');
    try {
      const { data, error } = await sb.rpc('sbuild_submit_work_report_supplement', { ...details, p_operation_id: operation.id });
      if (!canSubmit()) return;
      if (error) {
        ui.text(feedback, error.code === 'PGRST202' ? 'unavailable' : 'failed');
        return;
      }
      if (typeof data !== 'string' || !reportId.test(data)) {
        ui.text(feedback, 'unconfirmed');
        return;
      }
      operation = undefined;
      ui.text(feedback, 'success');
      form.reset();
      try {
        await refresh();
      } catch {
        if (canSubmit()) ui.text(feedback, 'successRefresh');
      }
    } catch {
      if (canSubmit()) ui.text(feedback, 'unconfirmed');
    } finally {
      submit.disabled = false;
    }
  };
}
