import { localizedUi } from './app-language.js';

export function mountProjectSupplierDirectory(db, panel, getScope) {
  const ui = localizedUi(panel.ownerDocument, 'projectSupplierDirectory');
  const form = panel.querySelector('form');
  const save = form.querySelector('button[type=submit]');
  const result = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  const resetButton = panel.querySelector('[data-supplier-new]');
  let scope;
  let request = 0;
  let currentSupplier;
  let retry;
  let write;
  let needsFreshVersion = false;

  function resetForm() {
    form.reset();
    currentSupplier = undefined;
    retry = undefined;
    needsFreshVersion = false;
  }

  function clear() {
    request++;
    scope = undefined;
    write = undefined;
    resetForm();
    result.replaceChildren();
    ui.clear(status);
    form.hidden = true;
    panel.open = false;
    panel.hidden = true;
    save.disabled = false;
  }

  function sync() {
    const next = getScope();
    if (next?.actor !== scope?.actor || next?.project !== scope?.project) clear();
    scope = next;
    panel.hidden = !scope;
  }

  function live(ticket) {
    const current = getScope();
    return request === ticket && panel.open && scope?.actor === current?.actor && scope?.project === current?.project;
  }

  async function load(notice = '') {
    sync();
    if (!scope || !panel.open) return;
    const ticket = ++request;
    result.replaceChildren();
    form.hidden = true;
    ui.text(status, 'loading');
    try {
      const { data, error } = await db.rpc('sbuild_project_supplier_directory', { p_project_id: scope.project }, { get: true });
      if (!live(ticket)) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      for (const item of data) {
        const row = result.ownerDocument.createElement('li');
        const name = result.ownerDocument.createElement('span');
        if (item.archived) ui.text(name, 'archivedName', { name:item.name });
        else ui.plain(name, item.name);
        const button = result.ownerDocument.createElement('button');
        button.type = 'button';
        ui.text(button, 'edit');
        button.onclick = () => {
          if (!live(ticket) || write) return;
          currentSupplier = item;
          retry = undefined;
          if (needsFreshVersion) ui.clear(status);
          needsFreshVersion = false;
          save.disabled = false;
          form.elements.name.value = item.name;
          form.elements.archived.checked = item.archived;
          form.elements.name.focus();
        };
        row.append(name, ' ', button);
        result.append(row);
      }
      form.hidden = false;
      if (notice) ui.text(status, notice);
      else if (needsFreshVersion) ui.text(status, 'conflict');
      else if (data.length) ui.clear(status);
      else ui.text(status, 'empty');
    } catch {
      if (live(ticket)) {
        if (needsFreshVersion) form.hidden = false;
        ui.text(status, needsFreshVersion ? 'conflictLoadFailed' : 'loadFailed');
      }
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const ticket = request;
    if (!scope || !live(ticket) || write || needsFreshVersion || !form.elements.name.value.trim()) return;
    const fields = { p_project_id: scope.project, p_expected_revision: currentSupplier?.revision ?? 0,
      p_name: form.elements.name.value.trim(), p_archived: form.elements.archived.checked };
    const key = JSON.stringify([currentSupplier?.supplier_id, fields]);
    if (retry?.key !== key) retry = { key, supplier: currentSupplier?.supplier_id ?? crypto.randomUUID(), id: crypto.randomUUID() };
    const operation = {};
    write = operation;
    save.disabled = true;
    ui.text(status, 'saving');
    try {
      const { data, error } = await db.rpc('sbuild_save_project_supplier', {
        ...fields, p_supplier_id: retry.supplier, p_operation_id: retry.id,
      });
      if (!live(ticket)) return;
      if (error?.code === '40001') {
        retry = undefined;
        needsFreshVersion = true;
        await load('conflict');
        return;
      }
      if (error || !Number.isSafeInteger(data) || data < 1) throw error || new Error();
      resetForm();
      await load('saved');
    } catch {
      if (live(ticket)) ui.text(status, 'unconfirmed');
    } finally {
      if (write === operation) {
        write = undefined;
        save.disabled = needsFreshVersion;
      }
    }
  };
  resetButton.onclick = () => {
    if (write) return;
    if (needsFreshVersion) ui.clear(status);
    resetForm();
    save.disabled = false;
  };
  panel.ontoggle = () => {
    if (panel.open) void load();
    else {
      request++;
      write = undefined;
      save.disabled = needsFreshVersion;
      result.replaceChildren();
    }
  };
  return { sync, reset: clear };
}
