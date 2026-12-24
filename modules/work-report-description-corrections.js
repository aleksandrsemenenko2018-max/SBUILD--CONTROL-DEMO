import { explainQuantityImpact } from './report-correction-impact.js';
import { localizedUi } from './app-language.js';
const statuses = { proposed: 'На розгляді', accepted: 'Погоджено' };

export function mountReportDescriptionCorrections(db, row, report, permissions) {
  return mountCorrections(db, row, report, permissions);
}

export function mountReportQuantityCorrections(db, row, report, permissions) {
  return mountCorrections(db, row, report, permissions, true);
}

function mountCorrections(db, row, report, permissions, quantity = false) {
  const keyName = quantity ? 'quantity' : 'description';
  const ui = localizedUi(row.ownerDocument, 'reportCorrection');
  function element(tag, text = '') {
    const node = row.ownerDocument.createElement(tag);
    node.textContent = text;
    return node;
  }
  function field(parent, caption, size) {
    const label = element('label', caption);
    const control = element(size === 15 ? 'input' : 'textarea');
    if (size === 15) { control.type = 'text'; control.inputMode = 'decimal'; }
    control.required = true;
    control.maxLength = size;
    label.append(control);
    parent.append(label);
    return control;
  }
  const panel = element('details');
  const list = element('div');
  const status = element('p');
  status.setAttribute('role', 'status');
  const summary = element('summary', quantity ? 'Виправлення обсягу' : 'Виправлення опису');
  if (!quantity) ui.text(summary, 'descriptionTitle');
  panel.append(summary);
  if (quantity) panel.append(element('p', 'Окремий запис не змінює погоджений звіт, виставлений рахунок чи виплату.'));
  panel.append(status, list);
  row.append(panel);
  let sequence = 0;
  let busy = false;
  let retry;

  async function load(message = '') {
    if (!panel.open || !permissions.current()) return;
    const version = ++sequence;
    const current = () => version === sequence && panel.open && permissions.current();
    status.textContent = 'Завантажуємо виправлення…';
    list.replaceChildren();
    try {
      const { data, error } = await db.from('sbuild_work_report_' + keyName + '_correction_history')
        .select(quantity ? 'id,original_quantity,replacement_quantity,source_unit,reason,proposed_by,status,review_reason'
          : 'id,original_description,replacement_description,reason,proposed_by,status,review_reason')
        .eq('project_id', report.project_id).eq('report_id', report.id)
        .order('proposed_at', { ascending: false }).limit(50);
      if (!current()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      for (const correction of data) {
        const card = element('article');
        const badge = element('strong', statuses[correction.status]);
        if (correction.status === 'returned') ui.text(badge, 'returned');
        else if (!quantity && (correction.status === 'proposed' || correction.status === 'accepted')) ui.text(badge, correction.status);
        card.append(badge,
          element('p', quantity ? 'Початковий обсяг: ' + correction.original_quantity + ' ' + correction.source_unit : 'Початковий опис: ' + correction.original_description),
          element('p', quantity ? 'Запропонований обсяг: ' + correction.replacement_quantity + ' ' + correction.source_unit : 'Запропонований опис: ' + correction.replacement_description),
          element('p', 'Підстава: ' + correction.reason));
        if (correction.review_reason) card.append(element('p', 'Рішення: ' + correction.review_reason));
        if(quantity&&permissions.owner&&correction.status==='accepted'){
          const impact=element('button','Перевірити видані рахунки та виплати');
          impact.type='button';
          const context=element('div');
          card.append(impact,context);
          impact.onclick=async()=>{
            if(!current()||impact.disabled)return;
            impact.disabled=true;
            try{
              const {data,error}=await db.rpc('sbuild_owner_quantity_correction_impact',{
                p_project_id:report.project_id,p_correction_id:correction.id,
              },{get:true});
              if(!current())return;
              const lines=!error&&explainQuantityImpact(data);
              context.replaceChildren(...(lines||['Пов’язаний облік не вдалося перевірити.']).map(text=>element('p',text)));
            }catch{if(current())context.textContent='Пов’язаний облік не вдалося перевірити.';}
            finally{if(current())impact.disabled=false;}
          };
        }
        if (correction.status === 'proposed' && permissions.owner && permissions.actor !== correction.proposed_by) {
          const form = element('form');
          const reason = field(form, 'Підстава рішення', 1000);
          for (const [value, label] of [['accepted', quantity ? 'Погодити запис обсягу' : 'Погодити опис'], ['returned', 'Повернути виправлення']]) {
            const button = element('button', label);
            if (!quantity) ui.text(button, value === 'accepted' ? 'acceptDescription' : 'returnCorrection');
            button.value = value;
            form.append(button);
          }
          form.onsubmit = event => {
            event.preventDefault();
            if (!event.submitter || !reason.value.trim()) return;
            void write('sbuild_review_work_report_' + keyName + '_correction', {
              p_id: correction.id, p_outcome: event.submitter.value, p_reason: reason.value.trim(),
            }, event.submitter);
          };
          card.append(form);
        }
        list.append(card);
      }
      if (permissions.author) {
        const form = element('form');
        const replacement = field(form, quantity ? 'Виправлений обсяг роботи' : 'Виправлений опис роботи', quantity ? 15 : 150);
        const reason = field(form, 'Причина виправлення', 1000);
        const submit = element('button', quantity ? 'Подати виправлення обсягу' : 'Подати виправлення опису');
        if (!quantity) ui.text(submit, 'submitDescription');
        form.append(submit);
        form.onsubmit = event => {
          event.preventDefault();
          let next = replacement.value.trim();
          if (quantity) {
            next = next.replace(',', '.');
            if (!/^\d{1,11}(?:\.\d{1,3})?$/.test(next)) {
              status.textContent = 'Введіть обсяг від нуля з точністю до трьох знаків після коми.';
              return;
            }
          }
          const values = { p_report_id: report.id, ['p_replacement_' + keyName]: next,
            p_reason: reason.value.trim() };
          if (!next || !values.p_reason) return;
          const key = JSON.stringify(values);
          if (retry?.key !== key) retry = { key, id: crypto.randomUUID() };
          void write('sbuild_propose_work_report_' + keyName + '_correction', { ...values, p_id: retry.id });
        };
        list.append(form);
      }
      status.textContent = message || (data.length ? '' : (quantity ? 'Виправлень обсягу ще немає.' : 'Виправлень опису ще немає.'));
    } catch {
      if (current()) status.textContent = 'Не вдалося завантажити виправлення.';
    }

    async function write(operation, fields, reviewButton) {
      if (busy || !current()) return;
      busy = true;
      status.textContent = 'Зберігаємо…';
      try {
        const result = await db.rpc(operation, fields);
        if (!current()) return;
        if (result.error || result.data !== fields.p_id) throw result.error || new Error();
        retry = undefined;
        if (reviewButton && row.ownerDocument.activeElement === reviewButton) summary.focus();
        await load('Окремий запис збережено.');
      } catch {
        if (current()) status.textContent = 'Не вдалося підтвердити запис. Повторіть спробу.';
      } finally {
        busy = false;
      }
    }
  }
  panel.ontoggle = () => { if (panel.open) void load(); else sequence++; };
}
