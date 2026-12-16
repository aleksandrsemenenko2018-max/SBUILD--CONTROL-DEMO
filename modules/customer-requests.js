export function mountCustomerRequests(db, panel, getScope, managing = false) {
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
    return scope && fresh?.actor === scope.actor && fresh.project === scope.project;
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
    status.textContent = '';
  }

  function sync() {
    const next = getScope();
    if (next?.actor !== scope?.actor || next?.project !== scope?.project) reset();
    scope = next;
    panel.hidden = !scope;
    if (form) form.hidden = managing || !scope;
  }

  async function load(message = '') {
    if (!panel.open || !active()) return;
    const revision = ++generation;
    const project = scope.project;
    const current = () => revision === generation && panel.open && active();
    status.textContent = 'Завантажуємо заявки…';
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
        state.textContent = (request.status === 'acknowledged' ? 'Взято до розгляду' : 'Отримано') +
          ' · ' + String(request.submitted_at).slice(0, 10);
        item.append(title, description, state);
        if (managing && request.status === 'received') {
          const button = doc.createElement('button');
          button.type = 'button';
          button.textContent = 'Взяти до розгляду';
          button.onclick = () => void write('sbuild_acknowledge_customer_request', { p_request_id: request.id });
          item.append(button);
        }
        list.append(item);
      }
      status.textContent = message || (data.length ? '' : 'Заявок поки немає.');
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити заявки.';
    }
  }

  async function write(operation, values, after) {
    if (writeToken || !panel.open || !active()) return;
    const revision = generation;
    const current = () => revision === generation && panel.open && active();
    const token = {};
    writeToken = token;
    status.textContent = 'Зберігаємо…';
    try {
      const { data, error } = await db.rpc(operation, values);
      if (!current()) return;
      if (error || data !== (values.p_id ?? values.p_request_id)) throw error || new Error();
      after?.();
      await load('Збережено.');
    } catch {
      if (current()) status.textContent = 'Не вдалося підтвердити запис. Повторіть спробу.';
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
  return { sync, reset };
}
