const internalRoles = new Set(['owner', 'foreman', 'technical_director', 'commercial_director', 'brigadier', 'worker', 'accountant']);

export function mountUrgentServiceRequest({ sb, panel, getState }) {
  panel.innerHTML = `
    <h3>Термінове сервісне звернення</h3>
    <form id="urgentServiceRequestForm">
      <label>Назва термінового звернення<input name="title" minlength="3" maxlength="150" required></label>
      <label>Опис проблеми<textarea name="description" maxlength="4000" required></textarea></label>
      <button type="submit">Надіслати термінове звернення</button>
    </form>
    <p id="urgentServiceRequestStatus" role="status"></p>
  `;
  const form = panel.querySelector('form');
  const title = form.elements.title;
  const description = form.elements.description;
  const submit = form.querySelector('button');
  const status = panel.querySelector('[role=status]');
  const drafts = new Map();
  let current = null;

  function active(context) {
    if (!context) return false;
    const { user, profile, projects } = getState();
    return user?.id === context.actor && profile?.active && internalRoles.has(profile.role)
      && (projects || []).some(project => project.id === context.projectId);
  }

  function render() {
    const draft = current?.draft;
    panel.hidden = !draft;
    title.value = draft?.title || '';
    description.value = draft?.description || '';
    title.disabled = description.disabled = submit.disabled = !draft || draft.sending;
    status.textContent = draft?.message || '';
  }

  function setScope(context) {
    if (!active(context)) {
      current = null;
      render();
      return;
    }
    const key = JSON.stringify([context.actor, context.projectId]);
    if (!drafts.has(key)) drafts.set(key, {
      title: '', description: '', message: '', sending: false, requests: new Map(),
    });
    current = { actor: context.actor, projectId: context.projectId, key, draft: drafts.get(key) };
    render();
  }

  function reset() {
    drafts.clear();
    setScope(null);
  }

  function captureDraft() {
    if (!active(current) || current.draft.sending) return;
    current.draft.title = title.value;
    current.draft.description = description.value;
    current.draft.message = '';
    status.textContent = '';
  }

  async function submitRequest() {
    const context = current;
    if (!active(context) || context.draft.sending) return;
    captureDraft();
    const { draft, key, projectId } = context;
    const cleanTitle = draft.title.trim();
    const cleanDescription = draft.description.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 150 || !cleanDescription || cleanDescription.length > 4000) {
      draft.message = 'Вкажіть назву від 3 до 150 символів і опис проблеми.';
      render();
      return;
    }
    const payload = JSON.stringify([cleanTitle, cleanDescription]);
    if (!draft.requests.has(payload)) draft.requests.set(payload, crypto.randomUUID());
    const issueId = draft.requests.get(payload);
    draft.sending = true;
    draft.message = 'Надсилання термінового звернення…';
    render();

    let confirmed = false;
    try {
      const { data, error } = await sb.rpc('sbuild_submit_urgent_service_request', {
        p_request_id: issueId, p_project_id: projectId, p_title: cleanTitle, p_description: cleanDescription,
      });
      confirmed = !error && data === issueId;
    } catch {
      // An interrupted response may follow a committed request. Keep the UUID for a retry.
    }
    if (drafts.get(key) !== draft) return;
    draft.sending = false;
    if (confirmed) {
      draft.requests.delete(payload);
      draft.title = draft.description = '';
      draft.message = 'Термінове звернення прийнято. Його можна переглянути в розділі проблем об’єкта.';
    } else {
      draft.message = 'Не вдалося підтвердити звернення. Повторіть надсилання з тими самими даними.';
    }
    if (current?.key !== key || !active(current)) return;
    render();
    if (confirmed) panel.dispatchEvent(new CustomEvent('sbuild:urgent-service-requested', {
      bubbles: true, detail: { projectId, issueId },
    }));
  }

  form.addEventListener('input', captureDraft);
  form.addEventListener('submit', event => {
    event.preventDefault();
    void submitRequest();
  });
  reset();
  return { setScope, reset };
}
