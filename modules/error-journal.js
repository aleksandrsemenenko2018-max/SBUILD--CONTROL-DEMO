import { localizedUi } from './app-language.js';

export function mountErrorJournal({ db, panel, getAdmin }) {
  const ui = localizedUi(panel.ownerDocument, 'errorJournal');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  let revision = 0;
  let syncedActor;
  function sync() {
    const actor = getAdmin();
    const sameOwner = actor && actor === syncedActor;
    syncedActor = actor;
    panel.hidden = !actor;
    if (sameOwner && panel.open) return;
    revision++;
    list.replaceChildren();
    ui.clear(status);
    if (!sameOwner) panel.open = false;
  }
  panel.addEventListener('toggle', async () => {
    const actor = getAdmin();
    const request = ++revision;
    list.replaceChildren();
    ui.clear(status);
    if (!actor || !panel.open) return;
    const current = () => request === revision && panel.open && actor === getAdmin();
    try {
      const { data, error } = await db.rpc('sbuild_recent_error_journal', {}, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      for (const row of data) {
        const item = panel.ownerDocument.createElement('li');
        item.textContent = [row.occurred_at, row.module, row.error_code].join(' · ');
        list.append(item);
      }
      if (!data.length) ui.text(status, 'empty');
    } catch {
      if (current()) ui.text(status, 'unavailable');
    }
  });
  return { sync };
}
