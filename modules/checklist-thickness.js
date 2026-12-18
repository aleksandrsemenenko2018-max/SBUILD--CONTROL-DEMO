export function mountChecklistThickness(db, container, { checklist, items, canEdit, canManage, isCurrent }) {
  if (!items.length) return;
  const doc = container.ownerDocument;
  const make = (tag, text = '') => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const panel = make('details');
  const status = make('p');
  status.setAttribute('role', 'status');
  const work = make('div');
  const step = make('select');
  const stepLabel = make('label', 'Крок перевірки товщини');
  stepLabel.append(step);
  for (const [index, item] of items.entries()) step.add(new Option(item.text, String(index + 1)));
  panel.append(make('summary', 'Заміри товщини шару'), stepLabel, status, work);
  container.append(panel);

  const table = 'sbuild_quality_thickness_rules';
  let revision = 0;
  let busy = false;
  const measurementDrafts = new Map();
  let mountedMeasurement;
  function field(form, name, label, type) {
    const caption = make('label', label);
    const input = make('input');
    input.name = name;
    input.type = type;
    input.required = true;
    if (type === 'number') {
      input.min = '0.001';
      input.step = '0.001';
    } else {
      input.maxLength = 240;
    }
    caption.append(input);
    form.append(caption);
    return input;
  }
  async function load(message = '') {
    if (!panel.open || !isCurrent()) return;
    const current = ++revision;
    const stepNumber = Number(step.value);
    const valid = () => current === revision && panel.open && isCurrent();
    const editable = canEdit && !items[stepNumber - 1]?.done;
    const scope = { p_checklist_id: checklist.id, p_step_number: stepNumber };
    status.textContent = 'Завантаження замірів…';
    mountedMeasurement = undefined;
    work.replaceChildren();
    try {
      const rule = await db.from(table).select('min_mm,max_mm,project_reference')
        .eq('checklist_id', checklist.id).eq('step_number', stepNumber).maybeSingle();
      if (!valid()) return;
      if (rule.error) throw rule.error;
      const form = make('form');
      let send;
      let measured;
      if (rule.data) {
        const { min_mm, max_mm, project_reference } = rule.data;
        work.append(make('p', 'Допуск: ' + min_mm + '–' + max_mm + ' мм · ' + project_reference));
        const latest = await db.from('sbuild_quality_thickness_readings').select('measured_mm')
          .eq('checklist_id', checklist.id).eq('step_number', stepNumber).order('id', { ascending: false }).limit(1).maybeSingle();
        if (!valid()) return;
        if (latest.error) throw latest.error;
        if (latest.data) {
          const measured = Number(latest.data.measured_mm);
          work.append(make('p', 'Останній замір: ' + measured + ' мм · ' +
            (measured >= Number(min_mm) && measured <= Number(max_mm) ? 'у межах допуску' : 'поза допуском')));
        }
        if (editable) {
          measured = field(form, 'measured', 'Виміряна товщина, мм', 'number');
          measured.value = measurementDrafts.get(stepNumber)?.value ?? '';
          mountedMeasurement = { stepNumber, input: measured, valid };
          measured.addEventListener('input', () => {
            if (valid()) measurementDrafts.set(stepNumber, { value: measured.value });
          });
          send = () => db.rpc('sbuild_record_checklist_thickness', { ...scope, p_measured_mm: measured.valueAsNumber });
          form.append(make('button', 'Записати замір'));
        }
      } else if (editable && canManage && checklist.status === 'draft') {
        const min = field(form, 'min', 'Мінімальна товщина, мм', 'number');
        const max = field(form, 'max', 'Максимальна товщина, мм', 'number');
        const reference = field(form, 'reference', 'Проєктна вимога', 'text');
        send = () => db.rpc('sbuild_configure_checklist_thickness', {
          ...scope, p_min_mm: min.valueAsNumber, p_max_mm: max.valueAsNumber, p_project_reference: reference.value.trim()
        });
        form.append(make('button', 'Задати допуск'));
      } else {
        work.append(make('p', 'Для цього кроку немає проєктного допуску.'));
      }
      status.textContent = message;
      if (!send) return;
      form.onsubmit = async event => {
        event.preventDefault();
        if (!valid() || busy) return;
        busy = true;
        form.querySelector('button').disabled = true;
        const submitted = measured ? measurementDrafts.get(stepNumber) : undefined;
        try {
          const result = await send();
          if (result.error || typeof result.data !== 'boolean' || (!rule.data && result.data !== true)) {
            throw result.error || new Error('Сервер не підтвердив запис.');
          }
          const message = result.data ? 'Збережено.' : 'Замір поза допуском збережено. Крок ще не можна завершити.';
          if (measured && submitted && measurementDrafts.get(stepNumber) === submitted) {
            measurementDrafts.delete(stepNumber);
            const mounted = mountedMeasurement;
            if (!valid() && mounted?.stepNumber === stepNumber && mounted.valid() &&
                mounted.input.value === submitted.value) {
              mounted.input.value = '';
              status.textContent = message;
            }
          }
          if (!valid()) return;
          await load(message);
        } catch (error) {
          if (valid()) status.textContent = error?.message || 'Не вдалося зберегти замір.';
        } finally {
          busy = false;
          form.querySelector('button').disabled = false;
        }
      };
      work.append(form);
    } catch (error) {
      if (valid()) status.textContent = 'Заміри недоступні. ' + (error?.message || '');
    }
  }
  panel.addEventListener('toggle', () => { if (panel.open) void load(); else revision++; });
  step.addEventListener('change', () => void load());
}
