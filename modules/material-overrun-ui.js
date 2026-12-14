import { parseMoney } from './multicurrency.js';

const statuses = { proposed: 'На розгляді', accepted: 'Погоджено', returned: 'Повернуто' };
const uah = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function mountMaterialOverrun(db, container, { project, request, actor, owner, mayPropose, isCurrent }) {
  const doc = container.ownerDocument;
  function element(tag, text = '') {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  }
  function input(form, caption, size) {
    const label = element('label', caption);
    const control = element('input');
    Object.assign(control, { required: true, maxLength: size });
    label.append(control);
    form.append(label);
    return control;
  }
  const panel = element('details');
  panel.dataset.materialOverrun = '';
  const rows = element('div');
  const status = element('p');
  status.setAttribute('role', 'status');
  panel.append(element('summary', 'Погодження перевитрати'), status, rows);
  container.append(panel);
  let generation = 0;
  let saving = false;
  let pending;

  async function load(message = '') {
    if (!panel.open || !isCurrent()) return;
    const requestVersion = ++generation;
    const current = () => generation === requestVersion && panel.open && isCurrent();
    rows.replaceChildren();
    status.textContent = 'Завантажуємо запити…';
    try {
      const { data, error } = await db.from('sbuild_material_overrun_history')
        .select('id,extra_cents,currency,reason,status,proposed_by,review_reason')
        .eq('project_id', project).eq('request_id', request).order('proposed_at', { ascending: false }).limit(50);
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      for (const record of data) {
        const amount = Number(record.extra_cents);
        if (record.currency !== 'UAH' || !Number.isSafeInteger(amount)) throw new Error();
        const line = element('article');
        line.append(element('p', [uah.format(amount / 100), statuses[record.status], record.reason].join(' · ')));
        if (record.review_reason) line.append(element('p', record.review_reason));
        if (owner && record.status === 'proposed' && record.proposed_by !== actor) {
          const form = element('form');
          const reason = input(form, 'Підстава рішення', 1000);
          for (const [value, label] of [['accepted','Погодити перевитрату'],['returned','Повернути запит']]) {
            const action = element('button', label);
            action.value = value;
            form.append(action);
          }
          form.onsubmit = event => {
            event.preventDefault();
            if (!current() || !event.submitter || !reason.value.trim()) return;
            void save('sbuild_review_material_overrun', {
              p_id: record.id, p_outcome: event.submitter.value, p_reason: reason.value.trim(),
            });
          };
          line.append(form);
        }
        rows.append(line);
      }
      status.textContent = message || (data.length ? '' : 'Запитів на перевитрату немає.');
      if (!mayPropose) return;
      const form = element('form');
      const amount = input(form, 'Додаткові витрати, грн', 16);
      amount.inputMode = 'decimal';
      const reason = input(form, 'Підстава перевитрати', 1000);
      form.append(element('button', 'Подати запит на перевитрату'));
      form.onsubmit = event => {
        event.preventDefault();
        if (!current() || !reason.value.trim()) return;
        let cents;
        try { cents = Number(parseMoney(amount.value, 'UAH').minor); }
        catch { cents = null; }
        if (!Number.isSafeInteger(cents) || cents <= 0) {
          status.textContent = 'Вкажіть додаткову суму до двох знаків після коми.';
          return;
        }
        const values = { p_request_id: request, p_extra_cents: cents, p_reason: reason.value.trim() };
        const key = JSON.stringify(values);
        if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
        void save('sbuild_propose_material_overrun', { ...values, p_id: pending.id });
      };
      rows.append(form);
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити запити.';
    }
  }

  async function save(operation, values) {
    if (saving || !panel.open || !isCurrent()) return;
    const version = generation;
    const current = () => version === generation && panel.open && isCurrent();
    saving = true;
    try {
      const result = await db.rpc(operation, values);
      if (!current()) return;
      if (result.error || result.data !== values.p_id) throw new Error();
      pending = undefined;
      await load('Рішення або запит збережено.');
    } catch {
      if (current()) status.textContent = 'Не вдалося підтвердити запис. Повторіть спробу.';
    } finally {
      saving = false;
    }
  }
  panel.ontoggle = () => { if (panel.open) void load(); else generation++; };
}
