import { localizedUi } from './app-language.js';

export function mountChecklistThickness(db, container, { checklist, items, canEdit, canManage, isCurrent }) {
  if (!items.length) return;
  const doc = container.ownerDocument;
  const ui = localizedUi(doc,'checklistThickness'); const unconfirmedError = new Error('Сервер не підтвердив запис.');
  const make = (tag, text = '') => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const localized = (tag,key,params) => { const node=make(tag); ui.text(node,key,params); return node; };
  const panel = make('details');
  const status = make('p');
  status.setAttribute('role', 'status');
  const work = make('div');
  const step = make('select');
  const stepLabel = make('label'); stepLabel.append(localized('span','step'));
  stepLabel.append(step);
  for (const [index, item] of items.entries()) step.add(new Option(item.text, String(index + 1)));
  panel.append(localized('summary','title'), stepLabel, status, work);
  container.append(panel);

  const table = 'sbuild_quality_thickness_rules';
  let revision = 0;
  let busy = false;
  const measurementDrafts = new Map();
  let mountedMeasurement;
  function field(form, name, label, type) {
    const caption = make('label'); caption.append(localized('span',label));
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
    ui.text(status,'loading');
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
        work.append(localized('p','tolerance',{start:min_mm,end:max_mm,reference:project_reference}));
        const latest = await db.from('sbuild_quality_thickness_readings').select('measured_mm')
          .eq('checklist_id', checklist.id).eq('step_number', stepNumber).order('id', { ascending: false }).limit(1).maybeSingle();
        if (!valid()) return;
        if (latest.error) throw latest.error;
        if (latest.data) {
          const measured = Number(latest.data.measured_mm);
          work.append(localized('p',measured >= Number(min_mm) && measured <= Number(max_mm) ? 'latestInside' : 'latestOutside',{quantity:measured}));
        }
        if (editable) {
          measured = field(form, 'measured', 'measured', 'number');
          measured.value = measurementDrafts.get(stepNumber)?.value ?? '';
          mountedMeasurement = { stepNumber, input: measured, valid };
          measured.addEventListener('input', () => {
            if (valid()) measurementDrafts.set(stepNumber, { value: measured.value });
          });
          send = () => db.rpc('sbuild_record_checklist_thickness', { ...scope, p_measured_mm: measured.valueAsNumber });
          form.append(localized('button','record'));
        }
      } else if (editable && canManage && checklist.status === 'draft') {
        const min = field(form, 'min', 'min', 'number');
        const max = field(form, 'max', 'max', 'number');
        const reference = field(form, 'reference', 'reference', 'text');
        send = () => db.rpc('sbuild_configure_checklist_thickness', {
          ...scope, p_min_mm: min.valueAsNumber, p_max_mm: max.valueAsNumber, p_project_reference: reference.value.trim()
        });
        form.append(localized('button','configure'));
      } else {
        work.append(localized('p','noRule'));
      }
      if (message) ui.text(status,message); else ui.clear(status);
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
            throw result.error || unconfirmedError;
          }
          const message = result.data ? 'saved' : 'outsideSaved';
          if (measured && submitted && measurementDrafts.get(stepNumber) === submitted) {
            measurementDrafts.delete(stepNumber);
            const mounted = mountedMeasurement;
            if (!valid() && mounted?.stepNumber === stepNumber && mounted.valid() &&
                mounted.input.value === submitted.value) {
              mounted.input.value = '';
              if (message) ui.text(status,message); else ui.clear(status);
            }
          }
          if (!valid()) return;
          await load(message);
        } catch (error) {
          if (valid()) { if (error === unconfirmedError) ui.text(status,'unconfirmed'); else if (error?.message) ui.plain(status,error.message); else ui.text(status,'saveFailed'); }
        } finally {
          busy = false;
          form.querySelector('button').disabled = false;
        }
      };
      work.append(form);
    } catch (error) {
      if (valid()) ui.text(status,'unavailable',{message:error?.message || ''});
    }
  }
  panel.addEventListener('toggle', () => { if (panel.open) void load(); else revision++; });
  step.addEventListener('change', () => void load());
}
