export function buildProcurementPlan(assignments, shipments) {
  const approved = new Map(assignments.filter(row => row.request &&
    ['approved', 'ordered', 'delivered'].includes(row.request.status)).map(row => [row.request_id, row.request]));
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

export function mountProcurementPlan(db, container, { project, assignments, isCurrent }) {
  if (!assignments.length) return () => {};
  const doc = container.ownerDocument;
  const panel = doc.createElement('details');
  const summary = doc.createElement('summary');
  summary.textContent = 'План закупівель';
  const output = doc.createElement('div');
  panel.append(summary, output);
  container.append(panel);
  let revision = 0;
  async function refresh() {
    const ticket = ++revision;
    if (!panel.open || !isCurrent()) return;
    const valid = () => ticket === revision && panel.open && isCurrent();
    output.textContent = 'Завантажуємо план…';
    try {
      const { data, error } = await db.from('sbuild_material_shipments')
        .select('id,request_id,supplier_name,delivery_on,priority,status')
        .eq('project_id', project).in('request_id', assignments.map(row => row.request_id))
        .order('delivery_on').limit(500);
      if (!valid()) return;
      if (error || !Array.isArray(data) || data.length === 500) throw error || new Error();
      const { upcoming, unscheduled } = buildProcurementPlan(assignments, data);
      output.replaceChildren();
      for (const [heading, lines] of [
        ['Очікувані доставки', upcoming.map(row => [row.delivery_on, row.material, row.supplier_name,
          row.priority === 'urgent' ? 'термінова' : 'звичайна'].join(' · '))],
        ['Заявки без плану доставки', unscheduled.map(row => row.material_name + ' · ' + row.quantity + ' ' + row.unit)],
      ]) {
        const title = doc.createElement('h4');
        title.textContent = heading;
        const list = doc.createElement('ul');
        for (const text of lines.length ? lines : ['Немає записів.']) {
          const row = doc.createElement('li');
          row.textContent = text;
          list.append(row);
        }
        output.append(title, list);
      }
    } catch {
      if (valid()) output.textContent = 'Не вдалося повністю завантажити план. Відкрийте розділ повторно або перегляньте окремі заявки.';
    }
  }
  panel.ontoggle = refresh;
  return refresh;
}
