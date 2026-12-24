import { localizedUi } from './app-language.js';

export function mountCustomerRequests(db, panel, getScope, managing = false) {
  const ui = localizedUi(panel.ownerDocument, 'customerRequestUi');
  const form = panel.querySelector('form');
  const list = panel.querySelector('ol');
  const status = panel.querySelector('[role=status]');
  let scope;
  let generation = 0;
  let writeToken;
  let retry;
  let draftRevision = 0;
  if (form && !managing) form.addEventListener('input', () => { draftRevision++; });
  const active = () => {
    const fresh = getScope();
    return scope && fresh?.actor === scope.actor && fresh.project === scope.project && fresh.epoch === scope.epoch;
  };

  function reset() {
    generation++;
    scope = null;
    writeToken = undefined;
    retry = undefined;
    form?.reset();
    panel.open = false;
    panel.hidden = true;
    list.replaceChildren();
    ui.clear(status);
  }

  function sync() {
    const next = getScope();
    if (next?.actor !== scope?.actor || next?.project !== scope?.project || next?.epoch !== scope?.epoch) reset();
    scope = next;
    panel.hidden = !scope;
    if (form) form.hidden = managing || !scope;
  }

  async function load(message = '') {
    if (!panel.open || !active()) return;
    const revision = ++generation;
    const project = scope.project;
    const current = () => revision === generation && panel.open && active();
    ui.text(status, 'loading');
    list.replaceChildren();
    try {
      const { data, error } = await db.from('sbuild_customer_request_inbox')
        .select('id,subject,body,submitted_at,status').eq('project_id', project)
        .order('submitted_at', { ascending: false }).limit(100);
      if (!current()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      const doc = list.ownerDocument;
      for (const request of data) {
        const item = doc.createElement('li');
        const title = doc.createElement('strong');
        title.textContent = request.subject;
        const description = doc.createElement('p');
        description.textContent = request.body;
        const state = doc.createElement('p');
        ui.text(state, request.status === 'acknowledged' ? 'acknowledged' : 'received',
          { date:String(request.submitted_at).slice(0, 10) });
        item.append(title, description, state);
        if (managing && request.status === 'received') {
          const button = doc.createElement('button');
          button.type = 'button';
          ui.text(button, 'acknowledge');
          button.onclick = () => void write('sbuild_acknowledge_customer_request', { p_request_id: request.id });
          item.append(button);
        }
        list.append(item);
      }
      if (message) ui.text(status, message);
      else if (data.length) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (current()) ui.text(status, 'loadFailed');
    }
  }

  async function write(operation, values, after) {
    if (writeToken || !panel.open || !active()) return;
    const revision = generation;
    const current = () => revision === generation && panel.open && active();
    const token = {};
    writeToken = token;
    ui.text(status, 'saving');
    try {
      const { data, error } = await db.rpc(operation, values);
      if (!current()) return;
      if (error || data !== (values.p_id ?? values.p_request_id)) throw error || new Error();
      after?.();
      await load('saved');
    } catch {
      if (current()) ui.text(status, 'unconfirmed');
    } finally {
      if (writeToken === token) writeToken = undefined;
    }
  }

  if (form && !managing) form.onsubmit = event => {
    event.preventDefault();
    if (writeToken || !panel.open || !active()) return;
    const revision = draftRevision;
    const values = { p_project_id: scope.project, p_subject: form.elements.subject.value.trim(),
      p_body: form.elements.body.value.trim() };
    if (!values.p_subject || !values.p_body) return;
    const key = JSON.stringify(values);
    if (retry?.key !== key) retry = { key, id: crypto.randomUUID() };
    void write('sbuild_submit_customer_request', { ...values, p_id: retry.id }, () => {
      retry = undefined;
      if (revision === draftRevision) form.reset();
    });
  };
  panel.ontoggle = () => { if (panel.open) void load(); else generation++; };
  function getUnsentDraft() {
    if (managing || !form || !active() || writeToken) return;
    const { subject, body } = form.elements;
    if (subject.value || body.value) return { ...scope, subject: subject.value, body: body.value, retry };
  }
  function restoreUnsentDraft(draft) {
    if (!draft || managing || !form || !active() || draft.actor !== scope.actor ||
        draft.project !== scope.project || draft.epoch !== scope.epoch || writeToken || retry) return false;
    const { subject, body } = form.elements;
    if (!subject.value && !body.value) {
      subject.value = draft.subject;
      body.value = draft.body;
      retry = draft.retry;
      draftRevision++;
      panel.open = true;
    }
    return true;
  }
  return { sync, reset, getUnsentDraft, restoreUnsentDraft };
}
