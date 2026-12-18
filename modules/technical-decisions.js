import { getAppLanguage, localizedUi } from './app-language.js';

const internal = new Set(['owner', 'foreman', 'technical_director', 'commercial_director', 'brigadier', 'worker', 'accountant']);
const approvers = new Set(['owner', 'foreman']);
const decisionStates = new Set(['approved', 'returned', 'pending']);

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

export function mountTechnicalDecisions({ sb, panel, question, getState, pending = new Map() }) {
  const doc = panel.ownerDocument;
  const ui = localizedUi(doc, 'technicalDecision');
  panel.innerHTML = `
    <summary data-i18n="technicalDecision.section">Технічні рішення</summary>
    <ul data-decisions></ul>
    <form hidden>
      <label><span data-i18n="technicalDecision.previous">Попередня пропозиція</span> <select name="previous"></select></label>
      <label><span data-i18n="technicalDecision.reviewer">Хто розгляне пропозицію</span> <select name="reviewer" required></select></label>
      <label><span data-i18n="technicalDecision.proposal">Текст технічного рішення</span> <textarea name="proposal" maxlength="4000" required></textarea></label>
      <button type="submit" data-i18n="technicalDecision.submit">Подати технічне рішення</button>
    </form>
    <p role="status"></p>`;
  getAppLanguage(doc)?.render();
  const text = (node, label) => { ui.text(node, label); return node; };
  const label = (tag, key) => text(doc.createElement(tag), key);
  const form = panel.querySelector('form');
  const list = panel.querySelector('[data-decisions]');
  const status = panel.querySelector('[role="status"]');
  const { id: questionId, project_id: projectId } = question;
  let generation = 0;
  let disposed = false;
  let saving = false;
  let candidates = new Set();
  let revisable = new Set();
  let choicesFor = null;

  function current() {
    const { user, profile, projectId: activeProject } = getState();
    if (disposed || !user?.id || !profile?.active || !internal.has(profile.role) || activeProject !== projectId) return null;
    return { actor: user.id, role: profile.role };
  }

  function isCurrent(active, request) {
    const scoped = current();
    return !disposed && panel.isConnected && panel.open && generation === request &&
      scoped?.actor === active.actor && scoped.role === active.role;
  }

  async function save(button, method, params, { ticket, success } = {}) {
    const active = current();
    const request = generation;
    if (!active || !isCurrent(active, request) || saving || button.disabled) return;
    saving = true;
    button.disabled = true;
    ui.text(status, 'saving');
    try {
      const { data, error } = await sb.rpc(method, params);
      const confirmed = !error && (ticket ? data === params.p_id : data === true);
      if (confirmed && ticket) pending.delete(ticket);
      if (!isCurrent(active, request)) return;
      if (!confirmed) throw error || new Error('Unconfirmed technical decision');
      if (ticket) form.reset();
      const refreshed = generation + 1;
      await refresh();
      if (isCurrent(active, refreshed) && !status.textContent) ui.text(status, success);
    } catch {
      if (isCurrent(active, request)) ui.text(status, 'saveUnconfirmed');
    } finally {
      saving = false;
      button.disabled = false;
    }
  }

  function render(proposal, review, active) {
    const item = element('li');
    const state = review?.outcome ?? 'pending';
    item.append(element('p', proposal.proposal));
    if (decisionStates.has(state)) item.append(label('strong', state));
    if (proposal.previous_proposal_id) item.append(label('p', 'revision'));
    if (review?.reason) item.append(element('p', review.reason));
    if (review || !approvers.has(active.role) || proposal.reviewer_id !== active.actor || proposal.proposed_by === active.actor) {
      return item;
    }
    const reasonLabel = element('label');
    reasonLabel.append(label('span', 'reason'));
    const reason = element('textarea');
    reason.maxLength = 1000;
    reasonLabel.append(reason);
    item.append(reasonLabel);
    for (const [outcome, caption] of [['approved', 'approve'], ['returned', 'return']]) {
      const button = label('button', caption);
      button.type = 'button';
      button.onclick = () => {
        const p_reason = reason.value.trim() || null;
        if (outcome === 'returned' && !p_reason) {
          ui.text(status, 'needReason');
          return;
        }
        void save(button, 'sbuild_review_technical_decision', {
          p_proposal_id: proposal.id, p_outcome: outcome, p_reason
        }, { success: 'reviewed' });
      };
      item.append(button);
    }
    return item;
  }

  function restoreChoices(select, options, previous) {
    select.replaceChildren(...options);
    if (!previous) return;
    if (!options.some(option => option.value === previous)) {
      // An unavailable revision is not the same as an explicit new proposal.
      const unavailable = text(new Option('', previous), 'selectionUnavailable');
      unavailable.disabled = true;
      select.append(unavailable);
    }
    select.value = previous;
  }

  async function refresh() {
    const active = current();
    const request = ++generation;
    panel.hidden = !active;
    if (!active) choicesFor = null;
    form.hidden = true;
    list.replaceChildren();
    candidates = new Set();
    revisable = new Set();
    ui.clear(status);
    if (!active || !panel.open || !panel.isConnected) return;
    ui.text(status, 'loading');
    try {
      const [proposalsResult, roster] = await Promise.all([
        sb.from('sbuild_technical_decision_proposals')
          .select('id,previous_proposal_id,proposed_by,reviewer_id,proposal')
          .eq('project_id', projectId).eq('question_id', questionId)
          .order('proposed_at', { ascending: false }).order('id').limit(100),
        sb.rpc('sbuild_technical_decision_reviewers', { p_project_id: projectId, p_question_id: questionId })
      ]);
      if (!isCurrent(active, request)) return;
      if (proposalsResult.error) throw proposalsResult.error;
      const proposals = proposalsResult.data ?? [];
      const reviewsResult = proposals.length
        ? await sb.from('sbuild_technical_decision_reviews').select('proposal_id,outcome,reason')
          .in('proposal_id', proposals.map(proposal => proposal.id))
        : { data: [] };
      if (!isCurrent(active, request)) return;
      if (reviewsResult.error) throw reviewsResult.error;
      const reviews = new Map((reviewsResult.data ?? []).map(review => [review.proposal_id, review]));
      const eligible = (roster.data ?? []).filter(reviewer =>
        reviewer.user_id !== active.actor && approvers.has(reviewer.role));
      const changed = new Set(proposals.map(proposal => proposal.previous_proposal_id));
      const returned = proposals.filter(proposal =>
        proposal.proposed_by === active.actor && reviews.get(proposal.id)?.outcome === 'returned' && !changed.has(proposal.id));
      candidates = new Set(eligible.map(reviewer => reviewer.user_id));
      revisable = new Set(returned.map(proposal => proposal.id));
      const sameScope = choicesFor?.actor === active.actor && choicesFor.role === active.role;
      const reviewer = form.elements.reviewer;
      const previous = form.elements.previous;
      restoreChoices(reviewer, [text(new Option('', ''), 'chooseReviewer'),
        ...eligible.map(person => new Option(person.full_name, person.user_id))], sameScope ? reviewer.value : '');
      restoreChoices(previous, [text(new Option('', ''), 'newProposal'),
        ...returned.map(proposal => new Option(proposal.proposal.slice(0, 100), proposal.id))], sameScope ? previous.value : '');
      choicesFor = active;
      form.hidden = Boolean(roster.error) || !eligible.length;
      list.replaceChildren(...proposals.map(proposal => render(proposal, reviews.get(proposal.id), active)));
      if (roster.error) ui.text(status, 'rosterUnavailable');
      else if (!proposals.length) ui.text(status, 'empty');
      else ui.clear(status);
    } catch {
      if (isCurrent(active, request)) ui.text(status, 'unavailable');
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    const active = current();
    if (!active || form.hidden) return;
    const p_reviewer_id = form.elements.reviewer.value;
    const p_previous_id = form.elements.previous.value || null;
    const p_proposal = form.elements.proposal.value.trim();
    if (!candidates.has(p_reviewer_id) || (p_previous_id && !revisable.has(p_previous_id)) || !p_proposal) return;
    const params = { p_project_id: projectId, p_question_id: questionId, p_reviewer_id, p_previous_id, p_proposal };
    const ticket = JSON.stringify([active.actor, params]);
    if (!pending.has(ticket)) pending.set(ticket, crypto.randomUUID());
    void save(form.querySelector('button'), 'sbuild_propose_technical_decision', { ...params, p_id: pending.get(ticket) },
      { ticket, success: 'submitted' });
  };

  panel.hidden = !current();
  panel.addEventListener('toggle', refresh);
  return {
    refresh,
    dispose() {
      disposed = true;
      generation++;
      panel.hidden = true;
      panel.removeEventListener('toggle', refresh);
      panel.replaceChildren();
    }
  };
}
