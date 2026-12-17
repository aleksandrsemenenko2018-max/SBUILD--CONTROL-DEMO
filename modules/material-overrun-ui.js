import { localizedUi } from './app-language.js';
import { parseMoney } from './multicurrency.js';

const statuses = new Set(['proposed','accepted','returned']);
const uah = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

export function mountMaterialOverrun(db, container, { project, request, actor, owner, mayPropose, isCurrent }) {
  const doc = container.ownerDocument;
  const ui = localizedUi(doc,'materialOverrun');
  const translated = (tag,key) => { const node = element(tag); ui.text(node,key); return node; };
  function element(tag, text = '') {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  }
  function input(form, caption, size) {
    const label = element('label');
    label.append(translated('span',caption));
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
  panel.append(translated('summary', 'title'), status, rows);
  container.append(panel);
  let generation = 0;
  let saving = false;
  let pending;

  async function load(message = '') {
    if (!panel.open || !isCurrent()) return;
    const requestVersion = ++generation;
    const current = () => generation === requestVersion && panel.open && isCurrent();
    rows.replaceChildren();
    ui.text(status,'loading');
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
        const detail = element('p', uah.format(amount / 100) + ' · ');
        detail.append(translated('span', statuses.has(record.status) ? record.status : 'unknown'),
          doc.createTextNode(' · ' + record.reason));
        line.append(detail);
        if (record.review_reason) line.append(element('p', record.review_reason));
        if (owner && record.status === 'proposed' && record.proposed_by !== actor) {
          const form = element('form');
          const reason = input(form, 'reviewReason', 1000);
          for (const [value, label] of [['accepted','approve'],['returned','return']]) {
            const action = translated('button', label);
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
      if (message) ui.text(status,message);
      else if (data.length) ui.clear(status);
      else ui.text(status,'empty');
      if (!mayPropose) return;
      const form = element('form');
      const amount = input(form, 'amount', 16);
      amount.inputMode = 'decimal';
      const reason = input(form, 'reason', 1000);
      form.append(translated('button', 'submit'));
      form.onsubmit = event => {
        event.preventDefault();
        if (!current() || !reason.value.trim()) return;
        let cents;
        try { cents = Number(parseMoney(amount.value, 'UAH').minor); }
        catch { cents = null; }
        if (!Number.isSafeInteger(cents) || cents <= 0) {
          ui.text(status,'invalid');
          return;
        }
        const values = { p_request_id: request, p_extra_cents: cents, p_reason: reason.value.trim() };
        const key = JSON.stringify(values);
        if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
        void save('sbuild_propose_material_overrun', { ...values, p_id: pending.id });
      };
      rows.append(form);
    } catch {
      if (current()) ui.text(status,'loadFailed');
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
      await load('saved');
    } catch {
      if (current()) ui.text(status,'unconfirmed');
    } finally {
      saving = false;
    }
  }
  panel.ontoggle = () => { if (panel.open) void load(); else generation++; };
}
