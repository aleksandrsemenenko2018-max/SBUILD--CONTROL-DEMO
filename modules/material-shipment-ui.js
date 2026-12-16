import { localizedUi } from './app-language.js';

const labels = { planned: 'Заплановано', in_transit: 'У дорозі', delivered: 'Доставлено' };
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
  function labeled(form, title, control) {
    const label = element('label', title);
    label.append(control);
    form.append(label);
  }
  const panel = element('details');
  panel.dataset.materialShipment = '';
  const status = element('p');
  status.setAttribute('role', 'status');
  const list = element('div');
  panel.append(translated('summary','title'), status, list);
  row.append(panel);
  let revision = 0;
  let sending = false;
  let retry;

  function renderPlan(ship) {
    const item = element('article');
    item.append(element('p', [ship.supplier_name, ship.delivery_on,
      ship.priority === 'urgent' ? 'Термінова' : 'Звичайна', labels[ship.status]].join(' · ')));
    const next = nextStatus[ship.status];
    if (canManage && next) {
      const button = element('button', next === 'in_transit' ? 'Позначити відправлення' : 'Позначити доставку');
      button.type = 'button';
      button.onclick = () => void save('sbuild_advance_material_shipment',
        { p_id: ship.id, p_expected_revision: ship.revision, p_status: next }, Number.isInteger);
      item.append(button);
    }
    return item;
  }

  async function load(message = '') {
    if (!panel.open || !isCurrent()) return;
    const ticket = ++revision;
    const live = () => ticket === revision && panel.open && isCurrent();
    list.replaceChildren();
    ui.text(status,'loading');
    try {
      const { data, error } = await db.from('sbuild_material_shipments')
        .select('id,supplier_name,delivery_on,priority,status,revision')
        .eq('project_id', project).eq('request_id', request).order('created_at', { ascending: false }).limit(50);
      if (!live()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      list.append(...data.map(renderPlan));
      if (message || data.length) ui.plain(status,message);
      else ui.text(status,'empty');
      if (!canManage) return;
      const form = element('form');
      const supplier = element('input');
      Object.assign(supplier, { maxLength: 160, required: true });
      const directory = element('select');
      directory.append(new Option('Ввести назву вручну', ''));
      const delivery = element('input');
      Object.assign(delivery, { type: 'date', required: true });
      const priority = element('select');
      priority.append(new Option('Звичайна', 'standard'), new Option('Термінова', 'urgent'));
      const supplierLabel = element('label', 'Постачальник');
      supplierLabel.append(supplier);
      const toggleSupplier = () => {
        supplierLabel.hidden = Boolean(directory.value);
        supplier.required = !directory.value;
        supplier.disabled = Boolean(directory.value);
      };
      directory.onchange = toggleSupplier;
      const directoryLabel = element('label', 'Постачальник із довідника');
      directoryLabel.append(directory);
      directoryLabel.hidden = true;
      form.append(directoryLabel, supplierLabel);
      labeled(form, 'Планова дата доставки', delivery);
      labeled(form, 'Терміновість', priority);
      form.append(translated('button','create'));
      form.onsubmit = event => {
        event.preventDefault();
        if (!live() || (!directory.value && !supplier.value.trim()) || !delivery.value) return;
        const values = { p_request_id: request, p_delivery_on: delivery.value, p_priority: priority.value,
          ...(directory.value ? { p_supplier_id: directory.value } : { p_supplier_name: supplier.value.trim() }) };
        const key = JSON.stringify(values);
        if (retry?.key !== key) retry = { key, id: crypto.randomUUID() };
        const operation = directory.value ? 'sbuild_create_material_shipment_from_supplier' : 'sbuild_create_material_shipment';
        void save(operation, { ...values, p_id: retry.id }, value => {
          if (value !== retry.id) return false;
          retry = undefined;
          return true;
        });
      };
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

  async function save(operation, values, confirms) {
    if (sending || !isCurrent() || !panel.open) return;
    const ticket = revision;
    const live = () => ticket === revision && isCurrent() && panel.open;
    sending = true;
    try {
      const { data, error } = await db.rpc(operation, values);
      if (!live()) return;
      if (error || !confirms(data)) throw error || new Error();
      void onChange?.();
      await load(operation === 'sbuild_advance_material_shipment'
        ? 'Стан доставки збережено. Приймання на склад оформлюється окремо.'
        : 'Доставку заплановано.');
    } catch (error) {
      if (live()) status.textContent = error?.code === '40001'
        ? 'Стан доставки змінився. Відкрийте розділ повторно.'
        : 'Не вдалося підтвердити запис. Повторіть спробу.';
    } finally {
      sending = false;
    }
  }
  panel.ontoggle = () => { if (panel.open) void load(); else revision++; };
}
