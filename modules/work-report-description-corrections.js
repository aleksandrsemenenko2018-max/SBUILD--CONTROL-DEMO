const statuses = { proposed: 'На розгляді', accepted: 'Погоджено', returned: 'Повернуто' };

export function mountReportDescriptionCorrections(db, row, report, permissions) {
  function element(tag, text = '') {
    const node = row.ownerDocument.createElement(tag);
    node.textContent = text;
    return node;
  }
  function field(parent, caption, size) {
    const label = element('label', caption);
    const control = element('textarea');
    control.required = true;
    control.maxLength = size;
    label.append(control);
    parent.append(label);
    return control;
  }
  const panel = element('details');
  const list = element('div');
  const status = element('p');
  status.setAttribute('role', 'status');
  panel.append(element('summary', 'Виправлення опису'), status, list);
  row.append(panel);
  let sequence = 0;
  let busy = false;
  let retry;

  async function load(message = '') {
    if (!panel.open || !permissions.current()) return;
    const version = ++sequence;
    const current = () => version === sequence && panel.open && permissions.current();
    status.textContent = 'Завантажуємо виправлення…';
    list.replaceChildren();
    try {
      const { data, error } = await db.from('sbuild_work_report_description_correction_history')
        .select('id,original_description,replacement_description,reason,proposed_by,status,review_reason')
        .eq('project_id', report.project_id).eq('report_id', report.id)
        .order('proposed_at', { ascending: false }).limit(50);
      if (!current()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      for (const correction of data) {
        const card = element('article');
        card.append(element('strong', statuses[correction.status]),
          element('p', 'Початковий опис: ' + correction.original_description),
          element('p', 'Запропонований опис: ' + correction.replacement_description),
          element('p', 'Підстава: ' + correction.reason));
        if (correction.review_reason) card.append(element('p', 'Рішення: ' + correction.review_reason));
        if (correction.status === 'proposed' && permissions.owner && permissions.actor !== correction.proposed_by) {
          const form = element('form');
          const reason = field(form, 'Підстава рішення', 1000);
          for (const [value, label] of [['accepted', 'Погодити опис'], ['returned', 'Повернути виправлення']]) {
            const button = element('button', label);
            button.value = value;
            form.append(button);
          }
          form.onsubmit = event => {
            event.preventDefault();
            if (!event.submitter || !reason.value.trim()) return;
            void write('sbuild_review_work_report_description_correction', {
              p_id: correction.id, p_outcome: event.submitter.value, p_reason: reason.value.trim(),
            });
          };
          card.append(form);
        }
        list.append(card);
      }
      if (permissions.author) {
        const form = element('form');
        const replacement = field(form, 'Виправлений опис роботи', 150);
        const reason = field(form, 'Причина виправлення', 1000);
        form.append(element('button', 'Подати виправлення опису'));
        form.onsubmit = event => {
          event.preventDefault();
          const values = { p_report_id: report.id, p_replacement_description: replacement.value.trim(),
            p_reason: reason.value.trim() };
          if (!values.p_replacement_description || !values.p_reason) return;
          const key = JSON.stringify(values);
          if (retry?.key !== key) retry = { key, id: crypto.randomUUID() };
          void write('sbuild_propose_work_report_description_correction', { ...values, p_id: retry.id });
        };
        list.append(form);
      }
      status.textContent = message || (data.length ? '' : 'Виправлень опису ще немає.');
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити виправлення.';
    }

    async function write(operation, fields) {
      if (busy || !current()) return;
      busy = true;
      status.textContent = 'Зберігаємо…';
      try {
        const result = await db.rpc(operation, fields);
        if (!current()) return;
        if (result.error || result.data !== fields.p_id) throw result.error || new Error();
        retry = undefined;
        await load('Окремий запис збережено.');
      } catch {
        if (current()) status.textContent = 'Не вдалося підтвердити запис. Повторіть спробу.';
      } finally {
        busy = false;
      }
    }
  }
  panel.ontoggle = () => { if (panel.open) void load(); else sequence++; };
}
