export function mountQualityDeviations({ sb, host, checklist, mayPropose, manager, actor, isCurrent }) {
  const doc = host.ownerDocument;
  const panel = doc.createElement('details');
  const summary = doc.createElement('summary');
  summary.textContent = 'Відхилення від технології';
  const list = doc.createElement('ol');
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const proposal = doc.createElement('form');
  const description = doc.createElement('textarea');
  description.required = true;
  description.maxLength = 2000;
  const label = doc.createElement('label');
  label.append('Пояснення відхилення', description);
  const send = doc.createElement('button');
  send.textContent = 'Подати відхилення';
  proposal.append(label, send);
  proposal.hidden = !mayPropose;
  panel.append(summary, list, proposal, status);
  host.append(panel);
  let generation = 0;
  let pending;
  const current = request => generation === request && panel.open && panel.isConnected && isCurrent();

  async function review(event, decision, outcome, reason, request) {
    event.preventDefault();
    const button = event.submitter;
    if (!button || button.disabled || !current(request) || !reason.value.trim()) return;
    button.disabled = true;
    try {
      const { error } = await sb.rpc('sbuild_review_quality_deviation', {
        p_id: decision.id, p_outcome: outcome, p_reason: reason.value.trim()
      });
      if (error) throw error;
      if (current(request)) await load();
    } catch {
      if (current(request)) status.textContent = 'Рішення не підтверджено.';
    } finally { button.disabled = false; }
  }

  async function load() {
    const request = ++generation;
    list.replaceChildren();
    status.textContent = '';
    if (!current(request)) return;
    try {
      const { data, error } = await sb.from('sbuild_quality_deviation_history').select('*')
        .eq('checklist_id', checklist.id).limit(100);
      if (!current(request)) return;
      if (error || !Array.isArray(data)) throw new Error();
      for (const row of data) {
        const item = doc.createElement('li');
        const state = { proposed: 'На розгляді', approved: 'Погоджено', returned: 'Повернуто' }[row.status];
        item.textContent = [row.description, state, row.reason].filter(Boolean).join(' · ');
        if (manager && row.status === 'proposed' && row.proposed_by !== actor) {
          const response = doc.createElement('form');
          const reason = doc.createElement('input');
          reason.required = true;
          reason.maxLength = 2000;
          const tag = doc.createElement('label');
          tag.append('Причина рішення', reason);
          response.append(tag);
          for (const [value, text] of [['approved', 'Погодити відхилення'], ['returned', 'Повернути відхилення']]) {
            const button = doc.createElement('button');
            button.value = value;
            button.textContent = text;
            response.append(button);
          }
          response.onsubmit = event => review(event, row, event.submitter?.value, reason, request);
          item.append(response);
        }
        list.append(item);
      }
      if (!data.length) status.textContent = 'Заявлених відхилень немає.';
    } catch {
      if (current(request)) status.textContent = 'Історія відхилень недоступна.';
    }
  }

  panel.addEventListener('toggle', load);
  proposal.onsubmit = async event => {
    event.preventDefault();
    const request = generation;
    const text = description.value.trim();
    if (!text || !mayPropose || send.disabled || !current(request)) return;
    if (pending?.text !== text) pending = { text, id: crypto.randomUUID() };
    send.disabled = true;
    try {
      const { error } = await sb.rpc('sbuild_propose_quality_deviation', {
        p_id: pending.id, p_checklist_id: checklist.id, p_description: text
      });
      if (error) throw error;
      pending = null;
      if (current(request)) {
        description.value = '';
        await load();
      }
    } catch {
      if (current(request)) status.textContent = 'Подання не підтверджено. Повторіть ті самі дані.';
    } finally { send.disabled = false; }
  };
}
