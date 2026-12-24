import { localizedUi } from './app-language.js';


export function mountAdditionalWorkProposals(db, panel, getScope) {
  const ui = localizedUi(panel.ownerDocument, 'extraProposal');
  const chooser = panel.querySelector('[data-additional-project]');
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('ol');
  let revision = 0;
  let actor;
  let role;
  let retry;
  let operation;
  const proposalSnapshot = () => JSON.stringify([
    'zone', 'description', 'unit', 'quantity', 'rate', 'currency',
  ].map(name => form.elements[name].value));

  async function load(projectId, notice = '') {
    const scope = getScope();
    const token = ++revision;
    if (actor !== scope?.actor || role !== scope?.role) {
      actor = scope?.actor;
      role = scope?.role;
      panel.open = false;
      chooser.replaceChildren();
      form.reset();
      retry = undefined;
      operation = undefined;
    }
    list.replaceChildren();
    ui.clear(status);
    form.hidden = true;
    panel.hidden = !scope?.projects.length;
    if (!scope?.projects.length || !panel.open) return;
    chooser.replaceChildren(ui.option('project'),
      ...scope.projects.map(project => new Option(project.name, project.id)));
    chooser.value = scope.projects.some(project => project.id === projectId) ? projectId : '';
    if (!chooser.value) return;
    const current = () => revision === token && panel.open && getScope()?.actor === actor &&
      getScope()?.role === role && chooser.value === projectId;
    ui.text(status, 'loading');
    try {
      const [history, zones] = await Promise.all([
        db.from('sbuild_additional_work_history').select(
          'id,zone_id,description,unit,quantity,worker_rate_minor,currency,status,reason,proposed_by')
          .eq('project_id', projectId).order('proposed_at', { ascending: false }).limit(50),
        db.from('sbuild_zones').select('id,name').eq('project_id', projectId).order('name'),
      ]);
      if (!current()) return;
      if (history.error || zones.error || !Array.isArray(history.data) || !Array.isArray(zones.data)) throw new Error();
      const names = new Map(zones.data.map(zone => [zone.id, zone.name]));
      const doc = panel.ownerDocument;
      for (const work of history.data) {
        const item = doc.createElement('li');
        const summary = doc.createElement('p');
        const details = [names.get(work.zone_id), work.description, work.quantity + ' ' + work.unit].filter(Boolean).join(' · ');
        if (['proposed', 'accepted', 'returned'].includes(work.status)) ui.text(summary, work.status, { description: details });
        else ui.plain(summary, details);
        item.append(summary);
        if (work.worker_rate_minor != null) {
          const rate = doc.createElement('p');
          ui.text(rate, 'rate', { message:
            new Intl.NumberFormat('uk-UA', { style: 'currency', currency: work.currency })
              .format(Number(work.worker_rate_minor) / 100) + ' / ' + work.unit });
          item.append(rate);
        }
        if (work.reason) {
          const note = doc.createElement('p');
          note.textContent = work.reason;
          item.append(note);
        }
        if (role === 'owner' && work.status === 'proposed' && work.proposed_by !== actor) {
          const decision = doc.createElement('form');
          const label = doc.createElement('label');
          const caption = doc.createElement('span');
          ui.text(caption, 'reason');
          label.append(caption);
          const reason = doc.createElement('input');
          Object.assign(reason, { required: true, maxLength: 1000 });
          label.append(reason);
          decision.append(label);
          for (const [value, text] of [['accepted', 'accept'], ['returned', 'return']]) {
            const button = doc.createElement('button');
            button.type = 'button';
            ui.text(button, text);
            button.onclick = () => {
              if (!current() || !reason.value.trim()) return;
              void write('sbuild_review_additional_work', {
                p_id: work.id, p_outcome: value, p_reason: reason.value.trim(),
              });
            };
            decision.append(button);
          }
          // Enter in the reason field must not choose the first decision.
          decision.onsubmit = event => event.preventDefault();
          item.append(decision);
        }
        list.append(item);
      }
      if (notice || !history.data.length) ui.text(status, notice || 'empty');
      else ui.clear(status);
      if (['worker', 'brigadier'].includes(role)) {
        const selectedZone = form.elements.zone.value;
        form.elements.zone.replaceChildren(ui.option('zone'),
          ...zones.data.map(zone => new Option(zone.name, zone.id)));
        if (names.has(selectedZone)) form.elements.zone.value = selectedZone;
        form.hidden = false;
      }
    } catch {
      if (current()) ui.text(status, 'error');
    }
  }

  async function write(procedure, values, snapshot) {
    const scope = getScope();
    if (operation || !scope?.actor || !panel.open || !chooser.value) return;
    const marker = {};
    operation = marker;
    const token = revision;
    const project = chooser.value;
    const current = () => revision === token && panel.open && getScope()?.actor === scope.actor &&
      getScope()?.role === scope.role && chooser.value === project;
    ui.text(status, 'saving');
    try {
      const { data, error } = await db.rpc(procedure, values);
      if (!current()) return;
      if (error || data !== values.p_id) throw error || new Error();
      if (procedure === 'sbuild_propose_additional_work') {
        retry = undefined;
        if (proposalSnapshot() === snapshot) form.reset();
      }
      await load(project, 'saved');
    } catch {
      if (current()) ui.text(status, 'retry');
    } finally {
      if (operation === marker) operation = undefined;
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (operation || !['worker', 'brigadier'].includes(getScope()?.role) || !panel.open) return;
    const price = form.elements.rate.value.trim();
    const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(price);
    const amount = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null;
    const currency = form.elements.currency.value;
    if ((price && (amount === null || !currency)) || (!price && currency)) {
      ui.text(status, 'pair');
      return;
    }
    const details = {
      p_project_id: chooser.value, p_zone_id: form.elements.zone.value,
      p_description: form.elements.description.value.trim(), p_unit: form.elements.unit.value,
      p_quantity: form.elements.quantity.valueAsNumber, p_worker_rate_minor: amount, p_currency: currency || null,
    };
    if (!details.p_description || !details.p_zone_id || !Number.isFinite(details.p_quantity)) return;
    const key = JSON.stringify(details);
    if (retry?.key !== key) retry = { key, id: crypto.randomUUID() };
    void write('sbuild_propose_additional_work', { ...details, p_id: retry.id }, proposalSnapshot());
  };
  panel.ontoggle = () => { if (panel.open) void load(chooser.value); else revision++; };
  chooser.onchange = () => { form.reset(); form.elements.zone.value = ''; void load(chooser.value); };
  return { sync: () => load(chooser.value) };
}
