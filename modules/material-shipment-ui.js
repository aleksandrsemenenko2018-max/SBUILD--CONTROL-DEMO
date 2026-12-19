import { localizedUi } from './app-language.js';

const stateKeys = new Map([['planned','planned'],['in_transit','inTransit'],['delivered','delivered']]);
const nextStatus = { planned: 'in_transit', in_transit: 'delivered' };

export function mountMaterialShipments(db, row, { project, request, canManage, isCurrent, onChange }) {
  const doc = row.ownerDocument;
  const ui = localizedUi(doc, 'shipmentUi');
  const translated = (tag,key) => { const node = doc.createElement(tag); ui.text(node,key); return node; };
  function element(tag, text = '') {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  }
  const labelFor = (key, control) => {
    const label = element('label');
    label.append(translated('span',key), control);
    return label;
  };
  const option = (value,key) => {
    const node = new Option('',value);
    ui.text(node,key);
    return node;
  };
  const panel = element('details');
  panel.dataset.materialShipment = '';
  const status = element('p');
  status.setAttribute('role', 'status');
  const list = element('div');
  const title = translated('summary','title');
  panel.append(title, status, list);
  row.append(panel);
  let revision = 0;
  let sending = false;
  let retry;
  let readManualDraft;
  let manualDraft;

  function renderPlan(ship) {
    const item = element('article');
    const line = element('p');
    ui.text(line,'plan',t=>({name:ship.supplier_name,date:ship.delivery_on,
      priority:t('shipmentUi.'+(ship.priority==='urgent'?'urgent':'standard')),
      state:t('shipmentUi.'+stateKeys.get(ship.status))??''}));
    item.append(line);
    const next = nextStatus[ship.status];
    if (canManage && next) {
      const button = translated('button', next === 'in_transit' ? 'markSent' : 'markDelivered');
      button.type = 'button';
      button.onclick = () => void save('sbuild_advance_material_shipment',
        { p_id: ship.id, p_expected_revision: ship.revision, p_status: next }, Number.isInteger, button);
      item.append(button);
    }
    return item;
  }

  async function load(message = '') {
    if (!panel.open || !isCurrent()) return;
    const ticket = ++revision;
    const live = () => ticket === revision && panel.open && isCurrent();
    if (readManualDraft) manualDraft = retry ? readManualDraft() : undefined;
    readManualDraft = undefined;
    list.replaceChildren();
    ui.text(status,'loading');
    try {
      const { data, error } = await db.from('sbuild_material_shipments')
        .select('id,supplier_name,delivery_on,priority,status,revision')
        .eq('project_id', project).eq('request_id', request).order('created_at', { ascending: false }).limit(50);
      if (!live()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      list.append(...data.map(renderPlan));
      if (message) ui.text(status,message);
      else if (data.length) ui.clear(status);
      else ui.text(status,'empty');
      if (!canManage) return;
      const form = element('form');
      const supplier = element('input');
      Object.assign(supplier, { maxLength: 160, required: true });
      const directory = element('select');
      directory.append(option('','manual'));
      const delivery = element('input');
      Object.assign(delivery, { type: 'date', required: true });
      const priority = element('select');
      priority.append(option('standard','standard'), option('urgent','urgent'));
      const supplierLabel = labelFor('supplier',supplier);
      const toggleSupplier = () => {
        supplierLabel.hidden = Boolean(directory.value);
        supplier.required = !directory.value;
        supplier.disabled = Boolean(directory.value);
      };
      directory.onchange = toggleSupplier;
      const directoryLabel = labelFor('directory',directory);
      directoryLabel.hidden = true;
      form.append(directoryLabel, supplierLabel, labelFor('date',delivery), labelFor('priority',priority));
      form.append(translated('button','create'));
      form.onsubmit = event => {
        event.preventDefault();
        if (sending || !live() || (!directory.value && !supplier.value.trim()) || !delivery.value) return;
        const values = { p_request_id: request, p_delivery_on: delivery.value, p_priority: priority.value,
          ...(directory.value ? { p_supplier_id: directory.value } : { p_supplier_name: supplier.value.trim() }) };
        const key = JSON.stringify(values);
        if (retry?.key !== key) retry = { key, id: crypto.randomUUID() };
        const operation = directory.value ? 'sbuild_create_material_shipment_from_supplier' : 'sbuild_create_material_shipment';
        const sent = retry;
        void save(operation, { ...values, p_id: sent.id }, value => {
          if (value !== sent.id) return false;
          if (retry === sent) retry = undefined;
          return true;
        });
      };
      if (manualDraft && retry) {
        supplier.value = manualDraft.supplier;
        delivery.value = manualDraft.date;
        priority.value = manualDraft.priority;
      }
      manualDraft = undefined;
      readManualDraft = () => directory.value ? undefined :
        { supplier:supplier.value,date:delivery.value,priority:priority.value };
      list.append(form);
      try {
        const suppliers = await db.rpc('sbuild_project_supplier_directory', { p_project_id: project }, { get: true });
        if (!live() || suppliers.error || !Array.isArray(suppliers.data)) return;
        const active = suppliers.data.filter(item => !item.archived && item.supplier_id && item.name);
        directory.append(...active.map(item => new Option(item.name, item.supplier_id)));
        directoryLabel.hidden = active.length === 0;
      } catch {
        // The existing manual supplier field remains available.
      }
    } catch {
      if (live()) ui.text(status,'failed');
    }
  }

  async function save(operation, values, confirms, sourceControl) {
    if (sending || !isCurrent() || !panel.open) return;
    const ticket = revision;
    const live = () => ticket === revision && isCurrent() && panel.open;
    sending = true;
    try {
      const { data, error } = await db.rpc(operation, values);
      if (!live()) return;
      if (error || !confirms(data)) throw error || new Error();
      // Only move focus if the confirmed refresh will remove the still-active control.
      if (sourceControl && doc.activeElement === sourceControl) title.focus();
      void onChange?.();
      await load(operation === 'sbuild_advance_material_shipment'
        ? 'saved' : 'scheduled');
    } catch (error) {
      if (live()) ui.text(status,error?.code === '40001' ? 'conflict' : 'unconfirmed');
    } finally {
      sending = false;
    }
  }
  panel.ontoggle = () => { if (panel.open) void load(); else revision++; };
}
