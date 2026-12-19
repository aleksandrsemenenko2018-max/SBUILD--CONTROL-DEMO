import { localizedUi } from './app-language.js';
function approvedRequests(assignments) {
  return new Map(assignments.filter(row => row.request &&
    ['approved', 'ordered', 'delivered'].includes(row.request.status)).map(row => [row.request_id, row.request]));
}

export function buildProcurementPlan(assignments, shipments) {
  const approved = approvedRequests(assignments);
  const byRequest = new Set();
  const upcoming = [];
  for (const shipment of shipments) {
    const request = approved.get(shipment.request_id);
    if (!request) continue;
    byRequest.add(shipment.request_id);
    if (shipment.status !== 'delivered') upcoming.push({ ...shipment, material: request.material_name });
  }
  upcoming.sort((a, b) => a.delivery_on.localeCompare(b.delivery_on) ||
    Number(b.priority === 'urgent') - Number(a.priority === 'urgent') || a.id.localeCompare(b.id));
  const unscheduled = [...approved.entries()].filter(([id, request]) => !byRequest.has(id) && request.status !== 'delivered')
    .map(([, request]) => request);
  return { upcoming, unscheduled };
}

export function groupSupplierDeliveries(assignments, shipments) {
  const requests = approvedRequests(assignments);
  const suppliers = new Map();
  const seen = new Set();
  for (const shipment of shipments) {
    const request = requests.get(shipment.request_id);
    const supplier = shipment.supplier_name?.trim().replace(/\s+/g, ' ').normalize('NFC');
    if (!request || !supplier || seen.has(shipment.id)) continue;
    seen.add(shipment.id);
    const key = shipment.supplier_id ? 'id:' + shipment.supplier_id : 'name:' + supplier.toLocaleLowerCase('uk');
    const group = suppliers.get(key) ?? { supplier, deliveries: [] };
    group.deliveries.push({ id: shipment.id, day: shipment.delivery_on,
      material: request.material_name, status: shipment.status,
      ...(shipment.supplier_id ? { supplier } : {}) });
    suppliers.set(key, group);
  }
  for (const group of suppliers.values()) {
    group.deliveries.sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id));
    if (group.deliveries[0]?.supplier) group.supplier = group.deliveries[0].supplier;
  }
  return [...suppliers.values()].sort((a, b) => a.supplier.localeCompare(b.supplier, 'uk'));
}

export function mountProcurementPlan(db, container, { project, assignments, showUnassigned, isCurrent, manualAssignment }) {
  if (!assignments.length && !showUnassigned) return () => {};
  const doc = container.ownerDocument;
  const ui = localizedUi(doc, 'procurementPlan');
  const translated = (tag, key) => {
    const node = doc.createElement(tag);
    ui.text(node, key);
    return node;
  };
  const cleanOption = new Map([['planned','planned'],['in_transit','inTransit'],['delivered','delivered']]);
  const panel = doc.createElement('details');
  const summary = translated('summary', 'title');
  const output = doc.createElement('div');
  panel.append(summary, output);
  container.append(panel);
  let revision = 0;
  async function refresh() {
    const ticket = ++revision;
    if (!panel.open || !isCurrent()) return;
    const valid = () => ticket === revision && panel.open && isCurrent();
    output.replaceChildren(translated('p', 'loading'));
    try {
      const fields = 'id,request_id,supplier_name,delivery_on,priority,status';
      const query = columns => db.from('sbuild_material_shipments').select(columns)
        .eq('project_id', project).in('request_id', assignments.map(row => row.request_id))
        .order('delivery_on').limit(500);
      const [shipments, approved] = await Promise.all([
        assignments.length ? query(fields + ',supplier_id') : { data: [] },
        showUnassigned
          ? db.from('sbuild_material_requests').select('id,material_name,quantity,unit')
            .eq('project_id', project).eq('status', 'approved').order('id').limit(500)
          : { data: [] },
      ]);
      let { data, error } = shipments;
      if (!valid()) return;
      if (error?.code === '42703') ({ data, error } = await query(fields));
      if (!valid()) return;
      if (error || !Array.isArray(data) || data.length === 500) throw error || new Error();
      const { upcoming, unscheduled } = buildProcurementPlan(assignments, data);
      const assigned = new Set(assignments.map(row => row.request_id));
      const unassigned = Array.isArray(approved.data) && !approved.error && approved.data.length < 500
        ? approved.data.filter(row => !assigned.has(row.id)) : null;
      const line = row => row.material_name + ' · ' + row.quantity + ' ' + row.unit;
      output.replaceChildren();
      for (const [heading, lines, emptyKey = 'empty'] of [
        ['upcoming', upcoming],
        ['unscheduled', unscheduled],
        ...(showUnassigned ? [['unassigned', unassigned ?? [], unassigned ? 'empty' : 'unassignedFailed']] : []),
      ]) {
        const title = translated('h4', heading);
        const list = doc.createElement('ul');
        for (const entry of lines.length ? lines : [null]) {
          const row = doc.createElement('li');
          const description = doc.createElement('span');
          if (!entry) ui.text(description,emptyKey);
          else if (heading === 'upcoming') {
            description.append(doc.createTextNode([entry.delivery_on,entry.material,entry.supplier_name].join(' · ')+' · '));
            const priority=doc.createElement('span');
            localizedUi(doc,'shipmentUi').text(priority,entry.priority==='urgent'?'urgent':'standard');
            description.append(priority);
          } else description.textContent = line(entry);
          row.append(description);
          if (entry && heading === 'unassigned' && manualAssignment) {
            const label = doc.createElement('label');
            label.append(translated('span','recipient'));
            const select = doc.createElement('select');
            const defaultOption = new Option('', '');
            ui.text(defaultOption,'choose');
            select.append(defaultOption);
            for (const [id, name] of manualAssignment.candidates) select.append(new Option(name, id));
            const button = translated('button','assign');
            button.type = 'button';
            button.disabled = true;
            select.onchange = () => { button.disabled = !select.value; };
            button.onclick = () => {
              if (valid() && select.value) void manualAssignment.submit(entry.id, select.value);
            };
            label.append(select);
            row.append(label, button);
          }
          list.append(row);
        }
        output.append(title, list);
      }
      const history = doc.createElement('details');
      const title = translated('summary','history');
      history.append(title);
      const groups = groupSupplierDeliveries(assignments, data);
      for (const { supplier, deliveries } of groups) {
        const vendor = doc.createElement('details');
        const label = doc.createElement('summary');
        label.textContent = supplier;
        const rows = doc.createElement('ul');
        for (const { day, material, status, supplier: recordedName } of deliveries) {
          const item = doc.createElement('li');
          item.append(doc.createTextNode([day, material].filter(Boolean).join(' · ') + ' · '));
          const state = doc.createElement('span');
          if (cleanOption.has(status)) localizedUi(doc,'shipmentUi').text(state,cleanOption.get(status));
          else ui.text(state,'unknown');
          item.append(state);
          if (recordedName && recordedName !== supplier) item.append(doc.createTextNode(' · ' + recordedName));
          rows.append(item);
        }
        vendor.append(label, rows);
        history.append(vendor);
      }
      if (!groups.length) {
        history.append(translated('p','emptyHistory'));
      }
      output.append(history);
    } catch {
      if (valid()) output.replaceChildren(translated('p','failed'));
    }
  }
  panel.ontoggle = refresh;
  return refresh;
}
