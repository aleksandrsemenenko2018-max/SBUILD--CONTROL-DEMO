export function mountMaterialEstimateLink(db, row, { project, request, isCurrent }) {
  const doc = row.ownerDocument;
  function make(tag, text = '') {
    const element = doc.createElement(tag);
    element.textContent = text;
    return element;
  }
  const panel = make('details');
  panel.dataset.materialEstimateLink = '';
  const status = make('p');
  status.setAttribute('role', 'status');
  const result = make('div');
  panel.append(make('summary', 'Зв’язок із рядком кошторису'), status, result);
  row.append(panel);
  let revision = 0;
  let busy = false;
  let pending;

  async function load(message = '') {
    if (!panel.open || !isCurrent()) return;
    const version = ++revision;
    const current = () => version === revision && panel.open && isCurrent();
    result.replaceChildren();
    status.textContent = 'Завантажуємо прив’язку…';
    try {
      const { data, error } = await db.from('sbuild_material_request_estimate_links')
        .select('estimate_item_id,linked_at').eq('project_id', project).eq('request_id', request).maybeSingle();
      if (!current()) return;
      if (error) throw new Error();
      if (data) {
        status.textContent = message || 'Заявку прив’язано до кошторису.';
        result.append(make('p', 'Рядок кошторису · ' + data.estimate_item_id));
        const history = await db.from('sbuild_material_estimate_movement_history')
          .select('created_at,material_name,kind,quantity,unit')
          .eq('project_id', project).eq('request_id', request).order('created_at', { ascending: false }).limit(30);
        if (!current()) return;
        if (history.error || !Array.isArray(history.data)) throw new Error();
        const list = make('ol');
        for (const record of history.data) {
          list.append(make('li', [record.created_at.slice(0, 10), record.material_name,
            record.kind, record.quantity + ' ' + record.unit].join(' · ')));
        }
        result.append(make('h4', 'Рухи після прив’язування'), list);
        if (!list.children.length) list.append(make('li', 'Рухів поки немає.'));
        return;
      }
      const candidates = await db.rpc('sbuild_material_estimate_candidates', { p_request_id: request }, { get: true });
      if (!current()) return;
      if (candidates.error || !Array.isArray(candidates.data)) throw new Error();
      if (!candidates.data.length) {
        status.textContent = 'Немає погоджених позицій із цією зоною й одиницею.';
        return;
      }
      status.textContent = 'Зв’язок застосовується до майбутніх складських рухів.';
      const choices = make('select');
      choices.add(new Option('Оберіть позицію кошторису', ''));
      for (const item of candidates.data) {
        choices.add(new Option(item.description + ' · ' + item.unit + ' · ' + item.estimate_item_id.slice(-8), item.estimate_item_id));
      }
      const label = make('label', 'Погоджена позиція');
      label.append(choices);
      const save = make('button', 'Прив’язати точний рядок');
      save.type = 'button';
      save.disabled = true;
      choices.onchange = () => { save.disabled = !choices.value; };
      save.onclick = async () => {
        if (!current() || !choices.value || busy) return;
        const selected = choices.value;
        if (pending !== selected) {
          if (!window.confirm('Прив’язати заявку до вибраного погодженого рядка?')) return;
          pending = selected;
        }
        busy = true;
        save.disabled = true;
        try {
          const result = await db.rpc('sbuild_link_material_request_estimate_item', {
            p_request_id: request, p_estimate_item_id: selected,
          });
          if (!current()) return;
          if (result.error || result.data !== request) throw new Error();
          pending = undefined;
          await load('Прив’язку збережено.');
        } catch {
          if (current()) status.textContent = 'Не вдалося підтвердити прив’язку. Повторіть спробу.';
        } finally {
          busy = false;
          save.disabled = false;
        }
      };
      result.append(label, save);
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити кошторисну прив’язку.';
    }
  }
  panel.ontoggle = () => { if (panel.open) void load(); else revision++; };
}
