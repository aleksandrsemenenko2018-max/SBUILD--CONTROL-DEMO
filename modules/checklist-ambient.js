const temperature = { step: '0.01' };
const humidity = { step: '0.01', min: '0', max: '100' };
const bounds = [
  ['min_c', 'Мінімальна температура, °C', temperature],
  ['max_c', 'Максимальна температура, °C', temperature],
  ['min_rh', 'Мінімальна відносна вологість, %', humidity],
  ['max_rh', 'Максимальна відносна вологість, %', humidity],
];

export function mountChecklistAmbient(db, container, { checklist, items, canEdit, canManage, isCurrent }) {
  if (!items.length) return;
  function element(tag, text = '') {
    const node = container.ownerDocument.createElement(tag);
    node.textContent = text;
    return node;
  }

  const panel = element('details');
  const chooser = element('select');
  const chooserLabel = element('label', 'Крок контролю температури й вологості');
  chooserLabel.append(chooser);
  for (const [index, item] of items.entries()) chooser.add(new Option(item.text, String(index + 1)));
  const output = element('div');
  const status = element('p');
  status.setAttribute('role', 'status');
  panel.append(element('summary', 'Температура й вологість'), chooserLabel, status, output);
  container.append(panel);
  let revision = 0;
  let writing = false;
  // Measurements belong to this mounted checklist and exact step, never to
  // localStorage or a different checklist. Configuration inputs are separate.
  const readingDrafts = new Map();
  const configurationDrafts = new Map();

  function addField(form, name, caption, limits) {
    const label = element('label', caption);
    const input = element('input');
    Object.assign(input, limits ? { type: 'number', ...limits } : { type: 'text', maxLength: 500 });
    input.name = name;
    input.required = true;
    label.append(input);
    form.append(label);
  }

  async function load(message = '') {
    if (!panel.open || !isCurrent()) return;
    const request = ++revision;
    const position = Number(chooser.value);
    const valid = () => request === revision && panel.open && isCurrent();
    const editable = canEdit && !items[position - 1].done;
    const atStep = query => query.eq('checklist_id', checklist.id).eq('step_number', position);
    status.textContent = 'Завантажуємо умови…';
    output.replaceChildren();
    try {
      const rule = await atStep(db.from('sbuild_quality_ambient_rules')
        .select('min_c,max_c,min_rh,max_rh,project_reference')).maybeSingle();
      if (!valid()) return;
      if (rule.error) throw rule.error;
      const form = element('form');
      let fields;
      let procedure;
      let label;
      if (rule.data) {
        const { min_c, max_c, min_rh, max_rh, project_reference } = rule.data;
        output.append(element('p', `${min_c}–${max_c} °C · ${min_rh}–${max_rh}% · ${project_reference}`));
        const latest = await atStep(db.from('sbuild_quality_ambient_readings').select('measured_c,measured_rh'))
          .order('id', { ascending: false }).limit(1).maybeSingle();
        if (!valid()) return;
        if (latest.error) throw latest.error;
        if (latest.data) {
          const { measured_c, measured_rh } = latest.data;
          const inside = Number(measured_c) >= Number(min_c) && Number(measured_c) <= Number(max_c) &&
            Number(measured_rh) >= Number(min_rh) && Number(measured_rh) <= Number(max_rh);
          output.append(element('p', `Останній замір: ${measured_c} °C · ${measured_rh}% · ${inside ? 'у межах допуску' : 'поза допуском'}`));
        }
        if (editable) {
          procedure = 'sbuild_record_checklist_ambient';
          fields = [['measured_c', 'Виміряна температура, °C', temperature],
            ['measured_rh', 'Виміряна відносна вологість, %', humidity]];
          label = 'Записати умови';
        }
      } else {
        output.append(element('p', 'Для цього кроку ще немає вимог проєкту.'));
        if (editable && canManage && checklist.status === 'draft') {
          procedure = 'sbuild_configure_checklist_ambient';
          fields = [...bounds, ['project_reference', 'Джерело вимог']];
          label = 'Задати умови';
        }
      }
      status.textContent = message;
      if (!procedure) return;
      for (const [name, caption, limits] of fields) addField(form, name, caption, limits);
      const reading = procedure === 'sbuild_record_checklist_ambient';
      const drafts = reading ? readingDrafts : configurationDrafts;
      const draft = drafts.get(position);
      for (const [name] of fields) form.elements[name].value = draft?.[name] ?? '';
      form.addEventListener('input', () => {
        if (!valid()) return;
        drafts.set(position, Object.fromEntries(fields.map(([name]) => [name, form.elements[name].value])));
      });
      const submit = element('button', label);
      form.append(submit);
      output.append(form);
      form.onsubmit = async event => {
        event.preventDefault();
        if (writing || !valid()) return;
        writing = true;
        submit.disabled = true;
        const values = Object.fromEntries(fields.map(([name,, limits]) => [
          'p_' + name, limits ? form.elements[name].valueAsNumber : form.elements[name].value.trim(),
        ]));
        const submittedDraft = drafts.get(position);
        try {
          const result = await db.rpc(procedure, { ...values, p_checklist_id: checklist.id, p_step_number: position });
          if (result.error || typeof result.data !== 'boolean') throw result.error || new Error();
          if (drafts.get(position) === submittedDraft) drafts.delete(position);
          if (!valid()) return;
          await load(result.data ? 'Збережено.' : 'Умови поза допуском. Для завершення кроку потрібен новий замір.');
        } catch {
          if (valid()) status.textContent = 'Не вдалося зберегти умови кроку.';
        } finally {
          writing = false;
          submit.disabled = false;
        }
      };
    } catch {
      if (valid()) status.textContent = 'Не вдалося завантажити умови кроку.';
    }
  }

  panel.ontoggle = () => { if (panel.open) void load(); else revision++; };
  chooser.onchange = () => void load();
}
