// Read the immutable source and exact report pins; do not infer matches from names.
export function mountVersionTrace(root, db, args, current) {
  const doc = root.ownerDocument;
  const element = (tag,text) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    if (tag==='button') node.type='button';
    return node;
  };
  const load = element('button','План, факт і додаткові роботи');
  const status = element('p','');
  status.role = 'status';
  const list = element('ol','');
  root.append(load,status,list);
  const live = () => load.isConnected && current();
  let pending = false;
  async function refresh() {
    if (pending || !live()) return;
    pending = load.disabled = true;
    list.replaceChildren();
    status.textContent = 'Завантажуємо дані версії…';
    try {
      const {data,error} = await db.rpc('sbuild_estimate_version_trace',args);
      if (!live()) return;
      if (error || data?.project_id!==args.p_project_id || data.import_id!==args.p_import_id ||
          data.version!==args.p_version || !Array.isArray(data.rows) || !Array.isArray(data.available)) throw Error();
      status.textContent = 'Версія '+data.version+'. Відхилення = затверджений факт позиції за всі версії мінус план. Додаткові роботи показано окремо.';
      for (const row of data.rows) {
        const li = element('li','');
        li.append(element('strong','#'+row.row_number+' · '+row.label),
          element('p',['План '+row.planned,'Факт '+row.approved,'Відхилення '+row.delta,
            'Зокрема за цією версією '+row.version_approved].map(s=>s+' '+row.unit).join(' · ')),
          element('p',[row.room,row.page && 'С. '+row.page,row.mark,row.pdf_sha256 && 'SHA-256 '+row.pdf_sha256,
            'Позиція '+row.item_id,...row.report_ids.map(id=>'Звіт '+id)].filter(Boolean).join(' · ')));
        li.style.overflowWrap='anywhere';
        const describe = extra => extra.label+' · '+extra.quantity+' '+extra.unit+' · '+extra.id;
        for (const extra of row.extras) li.append(element('p','Додаткова робота · '+describe(extra)));
        const options = data.available.filter(extra=>extra.zone_id && extra.zone_id===row.zone_id);
        if (options.length) {
          const select = element('select','');
          select.setAttribute('aria-label','Погоджена додаткова робота для рядка '+row.row_number);
          select.append(new Option('Оберіть окрему погоджену пропозицію',''),
            ...options.map(extra=>new Option(describe(extra),extra.id)));
          const link = element('button','Прив’язати без зміни плану');
          link.onclick = async()=>{
            const chosen = options.find(extra=>extra.id===select.value);
            if (!live() || pending || !chosen || !window.confirm('Прив’язати до рядка '+row.row_number+' версії '+data.version+'? '+describe(chosen))) return;
            pending = link.disabled = load.disabled = true;
            try {
              const answer = await db.rpc('sbuild_link_estimate_extra',{...args,p_row:row.row_number,p_proposal:chosen.id});
              if (answer.error || answer.data!==chosen.id) throw Error();
            } catch {
              if (live()) status.textContent = 'Зв’язок не підтверджено. Оновіть дані або повторіть вибір.';
              return;
            } finally { pending = link.disabled = load.disabled = false; }
            await refresh();
          };
          li.append(select,link);
        }
        list.append(li);
      }
    } catch {
      if (live()) {
        list.replaceChildren();
        status.textContent='Не вдалося отримати план і факт цієї версії.';
      }
    } finally { pending = load.disabled = false; }
  }
  load.onclick = refresh;
}
