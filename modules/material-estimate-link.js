import { localizedUi } from './app-language.js';

export function mountMaterialEstimateLink(db, row, { project, request, isCurrent }) {
  const doc = row.ownerDocument;
  function make(tag, text = '') {
    const element = doc.createElement(tag);
    element.textContent = text;
    return element;
  }
  const ui = localizedUi(doc, 'materialEstimateBudget');
  function caption(tag, key, parameters) {
    const element = make(tag);
    ui.text(element, key, parameters);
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
        const budget=make('fieldset'), budgetLegend=caption('legend','title');
        const loadBudget=caption('button','check'), budgetResult=make('div');
        loadBudget.type='button';
        budget.append(budgetLegend,loadBudget,budgetResult);
        result.append(budget);
        loadBudget.onclick=async()=>{
          if(!current()||loadBudget.disabled)return;
          loadBudget.disabled=true;
          budgetResult.replaceChildren();
          try {
            const scope={p_project_id:project,p_request_id:request};
            const answer=await db.rpc('sbuild_material_estimate_purchase_budget',scope,{get:true});
            if(!current())return;
            if(answer.error)throw Error();
            if(answer.data!=null){
              const n=BigInt(answer.data);
              budgetResult.append(caption('p','approved',{message:(n/100n).toLocaleString('uk-UA')+','+String(n%100n).padStart(2,'0')}));
              return;
            }
            const label=make('label');label.append(caption('span','amount'));
            const amount=make('input');amount.inputMode='decimal';amount.maxLength=18;label.append(amount);
            const reasonLabel=make('label');reasonLabel.append(caption('span','reason'));
            const reason=make('input');reason.maxLength=500;reasonLabel.append(reason);
            const confirmBudget=caption('button','confirm');
            confirmBudget.type='button';
            const notice=caption('p','notice');
            budgetResult.append(label,reasonLabel,confirmBudget,notice);
            let requestKey;
            confirmBudget.onclick=async()=>{
              if(!current()||confirmBudget.disabled)return;
              const match=/^(\d{1,13})(?:[.,](\d{1,2}))?$/.exec(amount.value.trim()), note=reason.value.trim();
              if(!match||!note){ui.text(notice,'invalid');return;}
              const cents=(BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0'))).toString();
              const key=JSON.stringify([cents,note]);
              if(requestKey?.key!==key){
                if(!window.confirm(ui.translate('prompt')))return;
                requestKey={key,id:crypto.randomUUID()};
              }
              confirmBudget.disabled=true;
              try{
                const saved=await db.rpc('sbuild_set_material_estimate_purchase_budget',{
                  ...scope,p_operation_id:requestKey.id,p_ceiling_cents:cents,p_reason:note,
                });
                if(!current())return;
                if(saved.error||saved.data!==requestKey.id)throw Error();
                budgetResult.replaceChildren(caption('p','saved'));
              }catch{if(current())ui.text(notice,'unconfirmed');}
              finally{if(current())confirmBudget.disabled=false;}
            };
          }catch{if(current())budgetResult.replaceChildren(caption('p','unavailable'));}
          finally{if(current())loadBudget.disabled=false;}
        };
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
        const unknown='Ліміт за фактичним використанням ще не підтверджено.';
        const warning = make('p', unknown);
        warning.setAttribute('role','status');
        const refreshWarning = make('button','Оновити підтверджене використання');
        refreshWarning.type='button';
        result.append(warning, refreshWarning);
        let warningRevision=0;
        async function loadWarning() {
          if (!current()) return;
          const latest=++warningRevision;
          const currentWarning=()=>current()&&latest===warningRevision;
          warning.textContent='Звіряємо підтверджене використання…';
          try {
            const { data: limits, error: limitError } = await db.rpc('sbuild_material_estimate_consumption_warning', {
              p_project_id: project, p_request_id: request,
            }, { get: true });
            if (!currentWarning()) return;
            if (limitError || !Array.isArray(limits) || limits.length !== 1) {
              warning.textContent=unknown;
              return;
            }
            const { planned_quantity, consumed_quantity, unit, level } = limits[0];
            const limitText = { normal: '', near: ' · Досягнуто 90% ліміту', over: ' · Перевитрата' };
            warning.textContent=Object.hasOwn(limitText, level)
              ? 'Підтверджене використання після прив’язування: ' + consumed_quantity + ' / ' +
                planned_quantity + ' ' + unit + limitText[level]
              : unknown;
          } catch {
            if(currentWarning()) warning.textContent=unknown;
          }
        }
        refreshWarning.onclick=loadWarning;
        await loadWarning();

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
