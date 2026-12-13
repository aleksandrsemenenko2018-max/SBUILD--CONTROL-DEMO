const internal = new Set(['owner', 'foreman', 'technical_director', 'commercial_director', 'brigadier', 'worker', 'accountant']);
const approvers = new Set(['owner', 'foreman']);
const labels = { approved: 'Погоджено', returned: 'Повернено', pending: 'Очікує розгляду' };

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

export function mountTechnicalDecisions({ sb, panel, question, getState, pending = new Map() }) {
  panel.innerHTML = `
    <summary>Технічні рішення</summary>
    <ul data-decisions></ul>
    <form hidden>
      <label>Попередня пропозиція <select name="previous"></select></label>
      <label>Хто розгляне пропозицію <select name="reviewer" required></select></label>
      <label>Текст технічного рішення <textarea name="proposal" maxlength="4000" required></textarea></label>
      <button type="submit">Подати технічне рішення</button>
    </form>
    <p role="status"></p>`;
  const form = panel.querySelector('form');
  const list = panel.querySelector('[data-decisions]');
  const status = panel.querySelector('[role="status"]');
  const { id: questionId, project_id: projectId } = question;
  let generation = 0;
  let disposed = false;
  let saving = false;
  let candidates = new Set();
  let revisable = new Set();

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
    status.textContent = 'Збереження…';
    try {
      const { error } = await sb.rpc(method, params);
      if (!error && ticket) pending.delete(ticket);
      if (!isCurrent(active, request)) return;
      if (error) throw error;
      if (ticket) form.reset();
      const refreshed = generation + 1;
      await refresh();
      if (isCurrent(active, refreshed) && !status.textContent) status.textContent = success;
    } catch {
      if (isCurrent(active, request)) status.textContent = 'Зміни не підтверджено. Перевірте доступ або повторіть ті самі дані.';
    } finally {
      saving = false;
      button.disabled = false;
    }
  }

  function render(proposal, review, active) {
    const item = element('li');
    item.append(element('p', proposal.proposal), element('strong', labels[review?.outcome ?? 'pending']));
    if (proposal.previous_proposal_id) item.append(element('p', 'Уточнення після повернення'));
    if (review?.reason) item.append(element('p', review.reason));
    if (review || !approvers.has(active.role) || proposal.reviewer_id !== active.actor || proposal.proposed_by === active.actor) {
      return item;
    }
    const label = element('label', 'Причина рішення ');
    const reason = element('textarea');
    reason.maxLength = 1000;
    label.append(reason);
    item.append(label);
    for (const [outcome, caption] of [['approved', 'Погодити технічне рішення'], ['returned', 'Повернути на доопрацювання']]) {
      const button = element('button', caption);
      button.type = 'button';
      button.onclick = () => {
        const p_reason = reason.value.trim() || null;
        if (outcome === 'returned' && !p_reason) {
          status.textContent = 'Вкажіть причину повернення.';
          return;
        }
        void save(button, 'sbuild_review_technical_decision', {
          p_proposal_id: proposal.id, p_outcome: outcome, p_reason
        }, { success: 'Рішення розглянуто.' });
      };
      item.append(button);
    }
    return item;
  }

  async function refresh() {
    const active = current();
    const request = ++generation;
    panel.hidden = !active;
    form.hidden = true;
    list.replaceChildren();
    candidates = new Set();
    revisable = new Set();
    status.textContent = '';
    if (!active || !panel.open || !panel.isConnected) return;
    status.textContent = 'Завантаження технічних рішень…';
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
      form.elements.reviewer.replaceChildren(new Option('Оберіть незалежного рецензента', ''),
        ...eligible.map(reviewer => new Option(reviewer.full_name, reviewer.user_id)));
      form.elements.previous.replaceChildren(new Option('Нова пропозиція', ''),
        ...returned.map(proposal => new Option(proposal.proposal.slice(0, 100), proposal.id)));
      form.hidden = Boolean(roster.error) || !eligible.length;
      list.replaceChildren(...proposals.map(proposal => render(proposal, reviews.get(proposal.id), active)));
      status.textContent = roster.error ? 'Список рецензентів недоступний.' :
        proposals.length ? '' : 'Технічних рішень ще немає.';
    } catch {
      if (isCurrent(active, request)) status.textContent = 'Технічні рішення цього питання недоступні.';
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
      { ticket, success: 'Технічне рішення подано.' });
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
