export function mountWarehousePriceHistory(sb, root, getContext) {
  const doc = root.ownerDocument;
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const list = doc.createElement('ul');
  const more = doc.createElement('button');
  more.type = 'button';
  more.textContent = 'Наступні рухи';
  root.append(status, list, more);
  const pageSize = 30;
  const format = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = value => value == null || !Number.isFinite(Number(value)) ? '—' : format.format(Number(value));
  let revision = 0;
  let current;
  let cursor;

  function reset() {
    revision++;
    current = cursor = null;
    status.textContent = '';
    list.replaceChildren();
    more.hidden = true;
    root.hidden = true;
  }

  async function read() {
    if (!current || more.disabled) return;
    const ticket = revision;
    const { actor, project } = current;
    const valid = () => {
      const next = getContext();
      return revision === ticket && next.actor === actor && next.project === project;
    };
    more.disabled = true;
    status.textContent = 'Завантаження цін…';
    try {
      const { data, error } = await sb.rpc('sbuild_owner_inventory_price_history', {
        p_project_id: project, p_limit: pageSize,
        p_before_created_at: cursor?.created_at ?? null, p_before_id: cursor?.id ?? null
      });
      if (!valid()) return;
      if (error) throw error;
      if (!Array.isArray(data) || data.some(row => row.project_id !== project)) throw new Error('Отримано дані іншого об’єкта.');
      for (const row of data) {
        const item = doc.createElement('li');
        item.textContent = [
          row.created_at.slice(0, 10), row.material_name, row.quantity + ' ' + row.unit,
          'Закупівля за одиницю: ' + money(row.purchase_price),
          'Ціна замовнику за одиницю: ' + money(row.customer_price)
        ].join(' · ');
        list.append(item);
      }
      cursor = data.at(-1) || cursor;
      more.hidden = data.length < pageSize;
      more.textContent = 'Наступні рухи';
      status.textContent = list.children.length ? '' : 'Рухів для об’єкта немає.';
    } catch (error) {
      if (!valid()) return;
      list.replaceChildren();
      cursor = null;
      status.textContent = error?.message ? 'Ціни недоступні. ' + error.message : 'Ціни недоступні.';
      more.hidden = false;
      more.textContent = 'Повторити';
    } finally {
      if (valid()) more.disabled = false;
    }
  }

  more.onclick = () => void read();
  function refresh() {
    const scope = getContext();
    if (current && current.actor === scope.actor && current.project === scope.project) return;
    reset();
    more.disabled = false;
    if (!scope.actor || !scope.project) return;
    current = scope;
    root.hidden = false;
    void read();
  }
  reset();
  return { refresh, reset };
}
