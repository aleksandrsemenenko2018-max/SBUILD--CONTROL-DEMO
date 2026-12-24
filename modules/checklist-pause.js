import { localizedUi } from './app-language.js';

const kinds = ['drying', 'technology'];
const calendar = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Europe/Kyiv' });

export function mountChecklistPause(db, container, { checklist, items, canEdit, canManage, isCurrent }) {
  if (!items.length) return;
  const ui = localizedUi(container.ownerDocument, 'checklistPause');
  function text(tag, key, parameters) {
    const node = element(tag);
    ui.text(node, key, parameters);
    return node;
  }
  function element(tag, text = '') {
    const node = container.ownerDocument.createElement(tag);
    node.textContent = text;
    return node;
  }
  function labeled(parent, caption, input) {
    const label = element('label');
    label.append(text('span', caption), input);
    parent.append(label);
  }
  const panel = element('details');
  const step = element('select');
  for (const [index, item] of items.entries()) step.add(new Option(item.text, String(index + 1)));
  panel.append(text('summary', 'title'));
  labeled(panel, 'step', step);
  const status = element('p');
  status.setAttribute('role', 'status');
  const content = element('div');
  panel.append(status, content);
  container.append(panel);
  let revision = 0;
  let writing = false;

  async function load(message = '') {
    if (!panel.open || !isCurrent()) return;
    const request = ++revision;
    const stepNumber = Number(step.value);
    const valid = () => request === revision && panel.open && isCurrent();
    const writable = canEdit && !items[stepNumber - 1].done;
    const keys = { p_checklist_id: checklist.id, p_step_number: stepNumber };
    const atStep = query => query.eq('checklist_id', checklist.id).eq('step_number', stepNumber);
    ui.text(status, 'loading');
    content.replaceChildren();
    try {
      const rule = await atStep(db.from('sbuild_quality_pause_rules')
        .select('duration_seconds,pause_kind,project_reference')).maybeSingle();
      if (!valid()) return;
      if (rule.error) throw rule.error;
      const form = element('form');
      let write;
      let label;
      if (rule.data) {
        const { duration_seconds, pause_kind, project_reference } = rule.data;
        const duration = Number(duration_seconds);
        content.append(text('p', 'details', translate => ({
          kind: kinds.includes(pause_kind) ? translate('checklistPause.' + pause_kind) : '—',
          duration, reference: project_reference,
        })));
        const start = await atStep(db.from('sbuild_quality_pause_starts').select('started_at')).maybeSingle();
        if (!valid()) return;
        if (start.error) throw start.error;
        if (start.data) {
          const timestamp = Date.parse(start.data.started_at);
          if (!Number.isFinite(timestamp)) throw new Error();
          content.append(text('p', 'started', { time: calendar.format(timestamp) }));
          content.append(text('p', 'earliest', { time: calendar.format(timestamp + duration * 1000) }));
        } else if (writable) {
          label = 'start';
          write = () => db.rpc('sbuild_start_checklist_pause', keys);
        }
      } else {
        content.append(text('p', 'notConfigured'));
        if (writable && canManage && checklist.status === 'draft') {
          const kind = element('select');
          kind.append(...kinds.map(value => {
            const option = new Option('', value); ui.text(option, value); return option;
          }));
          const duration = element('input');
          Object.assign(duration, { type: 'number', min: '1', step: '1', required: true });
          const reference = element('input');
          Object.assign(reference, { required: true, maxLength: 500 });
          labeled(form, 'type', kind);
          labeled(form, 'duration', duration);
          labeled(form, 'source', reference);
          label = 'configure';
          write = () => db.rpc('sbuild_configure_checklist_pause', { ...keys, p_pause_kind: kind.value,
            p_duration_seconds: duration.valueAsNumber, p_project_reference: reference.value.trim() });
        }
      }
      if (message) ui.text(status, message); else ui.clear(status);
      if (!write) return;
      const submit = text('button', label);
      form.append(submit);
      content.append(form);
      form.onsubmit = async event => {
        event.preventDefault();
        if (writing || !valid()) return;
        writing = true;
        submit.disabled = true;
        try {
          const result = await write();
          if (!valid()) return;
          if (result.error || !result.data) throw result.error || new Error();
          await load('saved');
        } catch {
          if (valid()) ui.text(status, 'writeFailed');
        } finally {
          writing = false;
          submit.disabled = false;
        }
      };
    } catch {
      if (valid()) ui.text(status, 'readFailed');
    }
  }

  panel.ontoggle = () => { if (panel.open) void load(); else revision++; };
  step.onchange = () => void load();
}
