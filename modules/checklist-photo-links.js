import { localizedUi } from './app-language.js';

export function mountChecklistPhotoLinks({ sb, host, checklist, items, editable, isCurrent }) {
  const doc = host.ownerDocument;
  const ui = localizedUi(doc, 'checklistPhotoLinks');
  const details = doc.createElement('details');
  const summary = doc.createElement('summary');
  ui.text(summary, 'title');
  const list = doc.createElement('ol');
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const form = doc.createElement('form');
  form.hidden = true;
  const field = (name, label) => {
    const wrapper = doc.createElement('label');
    const select = doc.createElement('select');
    select.name = name;
    select.required = true;
    const caption = doc.createElement('span'); ui.text(caption, label); wrapper.append(caption, select);
    form.append(wrapper);
    return select;
  };
  const step = field('step', 'stepLabel');
  const photo = field('photo', 'photoLabel');
  const save = doc.createElement('button');
  ui.text(save, 'link');
  form.append(save);
  details.append(summary, list, form, status);
  host.append(details);
  let generation = 0;
  let pending = false;
  let photoIds = new Set();
  let needsPhotoChoice = false;

  function current(request) {
    return generation === request && details.isConnected && details.open && isCurrent();
  }

  async function load() {
    const request = ++generation;
    const previousStep = step.value, previousPhoto = photo.value;
    form.hidden = true;
    list.replaceChildren();
    photoIds = new Set();
    ui.text(status, 'loading');
    try {
      const [links, photos] = await Promise.all([
        sb.from('sbuild_checklist_item_photos').select('item_number,photo_id')
          .eq('checklist_id', checklist.id).order('item_number').order('photo_id'),
        sb.from('sbuild_work_photos').select('id,stage,note,created_at')
          .eq('report_id', checklist.report_id).order('created_at')
      ]);
      if (!current(request)) return;
      if (links.error || photos.error || !Array.isArray(links.data) || !Array.isArray(photos.data)) throw new Error();
      const names = new Map(photos.data.map(row => [
        row.id, [row.stage, row.note, row.created_at?.slice(0, 16).replace('T', ' ')].filter(Boolean).join(' · ')
      ]));
      photoIds = new Set(names.keys());
      for (const link of links.data) {
        const name = names.get(link.photo_id);
        const item = items[link.item_number - 1];
        if (!item) continue;
        const line = doc.createElement('li');
        // A visible link is evidence of linkage, not proof that the photo
        // metadata or bytes are available. Never expose an unresolved ID.
        if (name) ui.plain(line, link.item_number + '. ' + item.text + ' · ' + name);
        else ui.text(line, 'linkedUnavailable', { count:link.item_number, description:item.text });
        list.append(line);
      }
      step.replaceChildren(...items.slice(0, 200).map((item, index) => new Option((index + 1) + '. ' + item.text, index + 1)));
      photo.replaceChildren(...Array.from(names, ([id, name]) => new Option(name, id)));
      if ([...step.options].some(option => option.value === previousStep)) step.value = previousStep;
      // Do not let rebuilding the options silently swap the photo the user chose.
      if (previousPhoto) needsPhotoChoice = !photoIds.has(previousPhoto);
      if (needsPhotoChoice) photo.selectedIndex = -1;
      else if (photoIds.has(previousPhoto)) photo.value = previousPhoto;
      form.hidden = !editable || !names.size || !items.length;
      if (list.childElementCount) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (current(request)) ui.text(status, 'unavailable');
    }
  }

  details.addEventListener('toggle', () => {
    if (details.open) void load();
    else { generation++; form.hidden = true; list.replaceChildren(); }
  });
  form.onsubmit = async event => {
    event.preventDefault();
    const request = generation;
    if (pending || !editable || !current(request) || !photoIds.has(photo.value) || !step.value) return;
    pending = true;
    save.disabled = true;
    try {
      const { data, error } = await sb.rpc('sbuild_link_checklist_item_photo', {
        p_checklist_id: checklist.id, p_item_number: Number(step.value), p_photo_id: photo.value
      });
      if (error || data !== true) throw new Error();
      // The link was confirmed for this checklist. A newer read from a
      // same-section reopen may have completed before the write.
      if (current(generation)) await load();
    } catch {
      if (current(request)) ui.text(status, 'linkUnconfirmed');
    } finally {
      pending = false;
      save.disabled = false;
    }
  };
}
