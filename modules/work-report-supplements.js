const reportId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function mountWorkReportSupplement(row, report, { sb, canSubmit, units, refresh }) {
  const panel = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Додати пропущену роботу';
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
  for (const [name, field] of [['Вид робіт', description], ['Обсяг', quantity], ['Одиниця', unit]]) {
    const label = document.createElement('label');
    label.textContent = name;
    field.required = true;
    label.append(field);
    form.append(label);
  }
  const submit = document.createElement('button');
  submit.textContent = 'Подати окремий звіт';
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
    feedback.textContent = 'Подаємо звіт…';
    try {
      const { data, error } = await sb.rpc('sbuild_submit_work_report_supplement', { ...details, p_operation_id: operation.id });
      if (!canSubmit()) return;
      if (error) {
        feedback.textContent = error.code === 'PGRST202'
          ? 'Додаткові звіти ще не доступні на цьому сервері.'
          : 'Не вдалося подати роботу. Повторіть спробу.';
        return;
      }
      if (typeof data !== 'string' || !reportId.test(data)) {
        feedback.textContent = 'Не вдалося підтвердити подання. Повторіть спробу.';
        return;
      }
      operation = undefined;
      feedback.textContent = 'Окремий звіт подано на погодження.';
      form.reset();
      try {
        await refresh();
      } catch {
        if (canSubmit()) feedback.textContent += ' Оновіть список, щоб побачити його.';
      }
    } catch {
      if (canSubmit()) feedback.textContent = 'Не вдалося підтвердити подання. Повторіть спробу.';
    } finally {
      submit.disabled = false;
    }
  };
}
