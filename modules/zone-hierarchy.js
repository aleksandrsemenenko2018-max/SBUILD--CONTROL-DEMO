import { getAppLanguage, translateAppText } from './app-language.js';
const segments = [...'ABCDEFG'];

function replaceOptions(select, rows, emptyLabel, setText) {
  const previous = select.value;
  select.replaceChildren(...(emptyLabel ? [setText(new Option('', ''),emptyLabel)] : []),
    ...rows.map(row => new Option(row.name, row.id)));
  if ([...select.options].some(option => option.value === previous)) select.value = previous;
}

export function mountZoneHierarchy({ sb, panel, getState }) {
  const language=getAppLanguage(panel.ownerDocument);
  const label=(node,key,parameters)=>{
    const token='zoneHierarchy.'+key;
    if(language)language.setText(node,token,parameters);else node.textContent=translateAppText('uk',token,parameters);
    return node;
  };
  const plain=(node,value)=>language?language.setPlainText(node,value):(node.textContent=value);
  const project = panel.querySelector('#zoneHierarchyProject');
  const form = panel.querySelector('#zoneHierarchyForm');
  const list = panel.querySelector('#zoneHierarchyList');
  const feedback = panel.querySelector('#zoneHierarchyStatus');
  const editId = form.elements.zone_id;
  const kind = form.elements.kind;
  const parent = form.elements.parent_id;
  const name = form.elements.name;
  const segment = form.elements.segment;
  const cancelEdit = panel.querySelector('#zoneHierarchyCancel');
  const submit = form.querySelector('button[type="submit"]');
  let zones = [];
  let generation = 0;

  function updateFields() {
    const parentKind = { room: 'floor', segment: 'room', subsegment: 'segment' }[kind.value];
    const byId = new Map(zones.map(zone => [zone.id, zone]));
    function parentPath(zone) {
      const names = [zone.name];
      for (let current = byId.get(zone.parent_id); current && names.length < 3; current = byId.get(current.parent_id)) {
        names.unshift(current.name);
      }
      return names.join(' / ');
    }
    const candidates = zones.filter(zone => zone.kind === parentKind).map(zone => ({
      id: zone.id, name: parentPath(zone),
    }));
    replaceOptions(parent, candidates, 'chooseParent', label);

    const editing = !!editId.value;
    kind.disabled = editing;
    parent.disabled = editing || !parentKind;
    parent.required = !!parentKind && !editing;
    parent.closest('label').classList.toggle('hidden', !parentKind);
    name.disabled = kind.value === 'segment' || kind.value === 'subsegment';
    name.required = !name.disabled;
    name.closest('label').classList.toggle('hidden', name.disabled);
    segment.disabled = !name.disabled;
    segment.required = !segment.disabled;
    segment.closest('label').classList.toggle('hidden', segment.disabled);
    const usedCodes = new Set(zones.filter(zone =>
      zone.kind === kind.value && zone.parent_id === parent.value && zone.id !== editId.value).map(zone => zone.name));
    const prefix = byId.get(parent.value)?.name;
    const codes = kind.value === 'subsegment'
      ? (prefix ? [1, 2, 3].map(number => prefix + number) : [])
      : segments;
    const codeLabel='zoneHierarchy.'+(kind.value==='subsegment'?'subsegment':'segment');
    segment.setAttribute('data-i18n-label',codeLabel);
    segment.setAttribute('aria-label',translateAppText(language?.language,codeLabel));
    replaceOptions(segment, codes.filter(value => !usedCodes.has(value)).map(value => ({ id: value, name: value })),
      kind.value === 'subsegment' ? 'chooseSubsegment' : 'chooseSegment', label);
    cancelEdit.classList.toggle('hidden', !editing);
    label(submit,editing?'saveName':'add');
  }

  function resetEditor() {
    form.reset();
    editId.value = "";
    updateFields();
  }

  function reset() {
    generation += 1;
    panel.open = false;
    zones = [];
    resetEditor();
    project.replaceChildren();
    list.replaceChildren();
    form.classList.add('hidden');
    plain(feedback,'');
  }

  function edit(zone) {
    editId.value = zone.id;
    kind.value = zone.kind;
    updateFields();
    parent.value = zone.parent_id || '';
    updateFields();
    name.value = zone.name;
    segment.value = name.disabled ? zone.name : '';
    (name.disabled ? segment : name).focus();
  }

  function render(manager) {
    const children = new Map();
    for (const zone of zones.filter(zone => zone.kind)) {
      const group = children.get(zone.parent_id) || [];
      group.push(zone);
      children.set(zone.parent_id, group);
    }
    function branch(parentId) {
      const group = document.createElement('ul');
      for (const zone of children.get(parentId) || []) {
        const row = document.createElement('li');
        const caption = document.createElement('span');
        caption.append(label(document.createElement('span'),zone.kind),' · ',zone.name);
        row.append(caption);
        if (manager && !(zone.kind === 'segment' && children.has(zone.id))) {
          const rename = document.createElement('button');
          rename.type = 'button';
          label(rename,'rename',{name:zone.name});
          rename.addEventListener('click', () => edit(zone));
          row.append(' ', rename);
        }
        if (children.has(zone.id)) row.append(branch(zone.id));
        group.append(row);
      }
      return group;
    }

    list.replaceChildren();
    if (children.has(null)) list.append(branch(null));
    const legacy = zones.filter(zone => !zone.kind);
    if (legacy.length) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      label(summary,'legacy');
      const items = document.createElement('ul');
      for (const zone of legacy) {
        const row = document.createElement('li');
        row.textContent = zone.name;
        items.append(row);
      }
      details.append(summary, items);
      list.append(details);
    }
  }

  async function load() {
    const request = ++generation;
    const { user, profile, projects } = getState();
    form.classList.add('hidden');
    list.replaceChildren();
    plain(feedback,'');
    if (!user || !profile?.active || !projects.length) {
      project.replaceChildren();
      label(feedback,'noProjects');
      return;
    }
    const manager = ['owner', 'foreman'].includes(profile.role);
    replaceOptions(project, projects);
    label(feedback,'loading');
    try {
      const { data, error } = await sb.from('sbuild_zones')
        .select('id,name,parent_id,kind').eq('project_id', project.value).order('name');
      if (request !== generation) return;
      if (error) {
        label(feedback,'loadError',{message:error.message});
        return;
      }
      zones = data || [];
      resetEditor();
      render(manager);
      form.classList.toggle('hidden', !manager);
      zones.length?plain(feedback,''):label(feedback,'noZones');
    } catch {
      if (request === generation) label(feedback,'unavailable');
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const projectId = project.value;
    const actor = getState().user?.id;
    if (!actor || !projectId) return;
    const zoneName = (name.disabled ? segment.value : name.value).trim();
    if (!zoneName) {
      label(feedback,'enterName');
      return;
    }
    submit.disabled = true;
    try {
      const { data, error } = editId.value
        ? await sb.from('sbuild_zones').update({ name: zoneName })
          .eq('project_id', projectId).eq('id', editId.value).select('id')
        : await sb.from('sbuild_zones').insert({
          name: zoneName, project_id: projectId, kind: kind.value, parent_id: parent.value || null,
        }).select('id');
      if (project.value !== projectId || getState().user?.id !== actor) return;
      if (error || !data?.length) {
        error?.message?plain(feedback,error.message):label(feedback,'cannotSave');
        return;
      }
      await load();
      if (!feedback.textContent) label(feedback,'saved');
    } catch {
      if (project.value === projectId && getState().user?.id === actor) {
        label(feedback,'saveError');
      }
    } finally {
      submit.disabled = false;
    }
  });

  cancelEdit.addEventListener('click', resetEditor);
  kind.addEventListener('change', updateFields);
  parent.addEventListener('change', updateFields);
  project.addEventListener('change', load);
  panel.addEventListener('toggle', () => { if (panel.open) load(); });
  panel.querySelector('#zoneHierarchyReload').addEventListener('click', load);
  return { reset };
}
