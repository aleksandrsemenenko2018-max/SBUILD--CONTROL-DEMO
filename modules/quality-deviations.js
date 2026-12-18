import { localizedUi } from './app-language.js';

export function mountQualityDeviations({ sb, host, checklist, mayPropose, manager, actor, isCurrent }) {
  const doc = host.ownerDocument;
  const ui = localizedUi(doc, 'checklistUi');
  const caption = key => {
    const node = doc.createElement('span');
    ui.text(node, key);
    return node;
  };
  const panel = doc.createElement('details');
  const summary = doc.createElement('summary');
  ui.text(summary, 'deviation');
  const list = doc.createElement('ol');
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const proposal = doc.createElement('form');
  const description = doc.createElement('textarea');
  description.required = true;
  description.maxLength = 2000;
  const label = doc.createElement('label');
  label.append(caption('explain'), description);
  const send = doc.createElement('button');
  ui.text(send, 'propose');
  proposal.append(label, send);
  proposal.hidden = !mayPropose;
  panel.append(summary, list, proposal, status);
  host.append(panel);
  let generation = 0;
  let pending;
  const decisionDrafts = new Map();
  const current = request => generation === request && panel.open && panel.isConnected && isCurrent();

  async function review(event, decision, outcome, reason, request) {
    event.preventDefault();
    const button = event.submitter;
    if (!button || button.disabled || !current(request) || !reason.value.trim()) return;
    const submittedReason = reason.value;
    const submittedDraft = decisionDrafts.get(decision.id);
    button.disabled = true;
    try {
      const { data, error } = await sb.rpc('sbuild_review_quality_deviation', {
        p_id: decision.id, p_outcome: outcome, p_reason: submittedReason.trim()
      });
      if (error || data === false) throw error || new Error();
      if (decisionDrafts.get(decision.id) === submittedDraft) decisionDrafts.delete(decision.id);
      if (current(request)) await load();
    } catch {
      if (current(request)) ui.text(status, 'decisionFailed');
    } finally { button.disabled = false; }
  }

  async function load() {
    const request = ++generation;
    list.replaceChildren();
    ui.clear(status);
    if (!current(request)) return;
    try {
      const { data, error } = await sb.from('sbuild_quality_deviation_history').select('*')
        .eq('checklist_id', checklist.id).limit(100);
      if (!current(request)) return;
      if (error || !Array.isArray(data)) throw new Error();
      for (const row of data) {
        const item = doc.createElement('li');
        const line = doc.createElement('span');
        line.style.whiteSpace = 'pre-wrap';
        ui.text(line, 'line', t => ({message: [row.description, t('checklistUi.' + row.status), row.reason].filter(Boolean).join(' · ')}));
        item.append(line);
        if (manager && row.status === 'proposed' && row.proposed_by !== actor) {
          const response = doc.createElement('form');
          const reason = doc.createElement('textarea');
          reason.value = decisionDrafts.get(row.id)?.text ?? '';
          reason.addEventListener('input', () => {
            if (!current(request)) return;
            if (reason.value) decisionDrafts.set(row.id, {text: reason.value});
            else decisionDrafts.delete(row.id);
          });
          reason.required = true;
          reason.maxLength = 2000;
          const tag = doc.createElement('label');
          tag.append(caption('decisionReason'), reason);
          response.append(tag);
          for (const [value, text] of [['approved', 'approveDeviation'], ['returned', 'returnDeviation']]) {
            const button = doc.createElement('button');
            button.value = value;
            ui.text(button, text);
            response.append(button);
          }
          response.onsubmit = event => review(event, row, event.submitter?.value, reason, request);
          item.append(response);
        }
        list.append(item);
      }
      if (!data.length) ui.text(status, 'deviationEmpty');
    } catch {
      if (current(request)) ui.text(status, 'deviationUnavailable');
    }
  }

  panel.addEventListener('toggle', load);
  proposal.onsubmit = async event => {
    event.preventDefault();
    const request = generation;
    const submittedValue = description.value;
    const text = submittedValue.trim();
    if (!text || !mayPropose || send.disabled || !current(request)) return;
    if (pending?.text !== text) pending = { text, id: crypto.randomUUID() };
    send.disabled = true;
    const operation = pending.id;
    try {
      const { data,error } = await sb.rpc('sbuild_propose_quality_deviation', {
        p_id: operation, p_checklist_id: checklist.id, p_description: text
      });
      if (error || data !== operation) throw error || new Error();
      pending = null;
      if (current(request)) {
        if (description.value === submittedValue) description.value = '';
        await load();
      }
    } catch {
      if (current(request)) ui.text(status, 'deviationFailed');
    } finally { send.disabled = false; }
  };
}
