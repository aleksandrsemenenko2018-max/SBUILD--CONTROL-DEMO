import { appLanguageOptions, localizedUi, translateAppText } from './app-language.js';
import { httpsUrl } from './upload-safety.js';
import { listWorkSpecialties } from './work-catalog.js';

export function mountProjectKnowledgeGuidance(db, panel, getScope) {
  const ui = localizedUi(panel.ownerDocument, 'projectGuidance');
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const result = panel.querySelector('ol');
  const search = panel.querySelector('[data-guidance-search]');
  const resetButton = panel.querySelector('[data-guidance-new]');
  const save = form.querySelector('button[type=submit]');
  const specialties = new Map(listWorkSpecialties().map(({ id, label }) => {
    const key = 'workSpecialty.' + id;
    return [id, { label, key, labels: appLanguageOptions.map(({ code }) => translateAppText(code, key) ?? label) }];
  }));
  const specialtyUi = localizedUi(panel.ownerDocument, 'workSpecialty');
  for (const [id, { label }] of specialties) {
    const option = new Option(label, id);
    specialtyUi.text(option, id);
    form.elements.specialty.append(option);
  }
  let scope;
  let revision = 0;
  let edit;
  let retry;
  let write;
  let lines = [];

  function resetForm() {
    form.reset();
    retry = undefined;
    edit = undefined;
  }

  function reset() {
    revision++;
    scope = undefined;
    write = undefined;
    lines = [];
    resetForm();
    save.disabled = false;
    search.value = '';
    result.replaceChildren();
    ui.clear(status);
    panel.open = false;
    panel.hidden = true;
  }

  function sync() {
    const next = getScope();
    if (next?.actor !== scope?.actor || next?.project !== scope?.project || next?.owner !== scope?.owner) reset();
    scope = next;
    panel.hidden = !scope;
    form.hidden = !scope?.owner;
  }

  function current(ticket) {
    const fresh = getScope();
    return ticket === revision && panel.open && scope && fresh?.actor === scope.actor &&
      fresh.project === scope.project && fresh.owner === scope.owner;
  }

  function render(ticket) {
    if (!current(ticket)) return;
    const needle = search.value.trim().toLocaleLowerCase('uk');
    result.replaceChildren();
    for (const guide of lines) {
      const specialty = specialties.get(guide.specialty_slug);
      const text = [guide.title, ...(specialty?.labels ?? [guide.specialty_slug]), guide.guidance, guide.conditions]
        .join(' ').toLocaleLowerCase('uk');
      if (needle && !text.includes(needle)) continue;
      const doc = result.ownerDocument;
      const row = doc.createElement('li');
      const title = doc.createElement('h4');
      title.textContent = guide.title;
      const metadata = doc.createElement('p');
      ui.text(metadata, 'revision', translate => ({
        name: specialty ? translate(specialty.key) ?? specialty.label : guide.specialty_slug,
        count: guide.version,
      }));
      const body = doc.createElement('p');
      body.textContent = guide.guidance;
      row.append(title, metadata, body);
      if (guide.conditions) {
        const constraints = doc.createElement('p');
        constraints.textContent = guide.conditions;
        row.append(constraints);
      }
      const source = httpsUrl(guide.source_url);
      if (source) {
        const link = doc.createElement('a');
        link.href = source;
        ui.text(link, 'link');
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        row.append(link);
      }
      if (scope.owner) {
        const update = doc.createElement('button');
        ui.text(update, 'edit');
        update.type = 'button';
        update.onclick = () => {
          if (!current(ticket)) return;
          edit = guide;
          retry = undefined;
          form.elements.specialty.value = guide.specialty_slug;
          form.elements.title.value = guide.title;
          form.elements.guidance.value = guide.guidance;
          form.elements.source.value = guide.source_url;
          form.elements.conditions.value = guide.conditions ?? '';
          form.elements.title.focus();
        };
        const history = doc.createElement('details');
        const caption = doc.createElement('summary');
        ui.text(caption, 'history');
        const versions = doc.createElement('ol');
        history.append(caption, versions);
        history.ontoggle = async () => {
          if (!history.open || !current(ticket)) return;
          try {
            const { data, error } = await db.from('sbuild_project_guidance_revisions')
              .select('version,title,guidance,source_url,recorded_at')
              .eq('project_id', scope.project).eq('guidance_id', guide.guidance_id)
              .order('version', { ascending: false }).limit(30);
            if (!history.open || !current(ticket)) return;
            if (error || !Array.isArray(data)) throw new Error();
            versions.replaceChildren();
            for (const version of data) {
              const entry = doc.createElement('li');
              entry.textContent = ['v' + version.version, version.title, version.guidance, version.source_url,
                String(version.recorded_at).slice(0, 10)].join(' · ');
              versions.append(entry);
            }
          } catch {
            if (!history.open || !current(ticket)) return;
            const entry = doc.createElement('li');
            ui.text(entry, 'historyFailed');
            versions.replaceChildren(entry);
          }
        };
        row.append(update, history);
      }
      result.append(row);
    }
  }

  async function load(message) {
    const ticket = ++revision;
    if (!current(ticket)) return;
    ui.text(status, 'loading');
    result.replaceChildren();
    lines = [];
    try {
      const { data, error } = await db.rpc('sbuild_project_guidance', { p_project_id: scope.project }, { get: true });
      if (!current(ticket)) return;
      if (error || !Array.isArray(data)) throw new Error();
      lines = data;
      render(ticket);
      if (message) ui.text(status, message);
      else if (lines.length) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (current(ticket)) ui.text(status, 'failed');
    }
  }

  panel.ontoggle = () => { if (panel.open) void load(); else revision++; };
  search.oninput = () => render(revision);
  resetButton.onclick = resetForm;
  form.onsubmit = async event => {
    event.preventDefault();
    const ticket = revision;
    if (!current(ticket) || !scope.owner || write || !form.checkValidity()) return;
    const source = httpsUrl(form.elements.source.value.trim());
    const title = form.elements.title.value.trim();
    const guidance = form.elements.guidance.value.trim();
    if (!source || !title || !guidance) {
      ui.text(status, 'invalid');
      return;
    }
    const payload = { p_project_id: scope.project, p_expected_version: edit?.version ?? 0,
      p_specialty_slug: form.elements.specialty.value, p_title: title, p_guidance: guidance,
      p_source_url: source, p_conditions: form.elements.conditions.value.trim() || null };
    const key = JSON.stringify([edit?.guidance_id, payload]);
    if (retry?.key !== key) retry = { key, id: crypto.randomUUID(), guide: edit?.guidance_id ?? crypto.randomUUID() };
    const marker = {};
    write = marker;
    save.disabled = true;
    try {
      const { data, error } = await db.rpc('sbuild_save_project_guidance', {
        ...payload, p_operation_id: retry.id, p_guidance_id: retry.guide,
      });
      if (!current(ticket)) return;
      if (error || data !== payload.p_expected_version + 1) {
        ui.text(status, error?.code === '40001' ? 'conflict' : 'unconfirmed');
        return;
      }
      resetForm();
      await load('saved');
    } catch {
      if (current(ticket)) ui.text(status, 'unconfirmed');
    } finally {
      if (write === marker) {
        write = undefined;
        save.disabled = false;
      }
    }
  };
  return { sync, reset };
}
