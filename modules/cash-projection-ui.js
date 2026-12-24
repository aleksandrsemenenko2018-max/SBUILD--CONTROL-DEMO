import {getAppLanguage,translateAppText} from './app-language.js';
import { projectCashFlow, summarizeCashFlow } from './estimate-finance.js';
import { parseLedgerAmount } from './project-finance-ledger.js';

function openingBalance(raw) {
  const value = raw.trim();
  const unsigned = value.replace(/^-/, '');
  if (/^0(?:[.,]0{1,2})?$/.test(unsigned)) return 0;
  return (value.startsWith('-') ? -1 : 1) * parseLedgerAmount(unsigned);
}

function format(cents) {
  const unsigned = cents < 0n ? -cents : cents;
  return (cents < 0n ? '−' : '') + (unsigned / 100n).toLocaleString('uk-UA') +
    ',' + String(unsigned % 100n).padStart(2, '0') + ' грн';
}

export function mountCashProjection(panel, db) {
  const language=getAppLanguage(panel.ownerDocument);
  const defaultText=(key,params)=>translateAppText('uk',key,params);
  function label(node,key,params){
    const token='cashProjection.'+key;
    if(language)language.setText(node,token,params);
    else node.textContent=defaultText(token,typeof params==='function'?params(defaultText):params);
    return node;
  }
  const clear=node=>language?language.setPlainText(node,''):(node.textContent='');
  const plain=(node,value)=>language?language.setPlainText(node,value):(node.textContent=value);
  const translate=key=>translateAppText(language?.language,'cashProjection.'+key);
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('ol');
  const movementPanel = panel.querySelector('[data-cash-movements]');
  const movementList = movementPanel.querySelector('ul');
  const period = panel.querySelector('[data-cash-period]');
  const load = panel.querySelector('[data-cash-load]');
  const save = panel.querySelector('[data-cash-save]');
  const compare = panel.querySelector('[data-cash-compare]');
  const compared = panel.querySelector('[data-cash-compare-results]');
  let actor;
  let project;
  let revision = 0;
  let scope = 0;
  let edits = 0;
  let dirty = false;
  let busy = false;
  const movements = [];

  function reset() {
    movements.length = 0;
    form.reset();
    form.elements.opening.readOnly = false;
    period.value = 'day';
    list.replaceChildren();
    movementList.replaceChildren();
    compared?.replaceChildren();
    movementPanel.hidden = true;
    clear(status);
    dirty = false;
    edits++;
  }

  function render(rows) {
    const summary = summarizeCashFlow(openingBalance(form.elements.opening.value), rows, period.value);
    list.replaceChildren(...summary.map(({ date, inflow, outflow, balance, minimumClosing }) => {
      const row = document.createElement('li');
      label(row,'graphRow',t=>({
        date,name:format(inflow),message:format(outflow),role:format(balance),
        count:minimumClosing<0n?t('cashProjection.minimum',{message:format(minimumClosing)}):''
      }));
      return row;
    }));
  }

  function renderMovements() {
    const ticket = scope;
    movementPanel.hidden = movements.length === 0;
    movementList.replaceChildren(...movements.map((movement, index) => {
      const row = document.createElement('li');
      const description=t=>({date:movement.date,name:t('cashProjection.'+movement.direction),message:format(BigInt(movement.amountCents))});
      const remove = document.createElement('button');
      remove.type = 'button';
      const caption=label(document.createElement('span'),'remove');
      caption.setAttribute('aria-hidden','true');
      const accessible=label(document.createElement('span'),'removeDetail',t=>({
        message:t('cashProjection.moveRow',description(t)), count:index+1
      }));
      accessible.className='cashProjectionSrOnly';
      remove.append(caption,accessible);
      remove.onclick = () => {
        if (scope !== ticket || !actor || !project || !row.isConnected || movements[index] !== movement) return;
        movements.splice(index, 1);
        dirty = true;
        edits++;
        compared?.replaceChildren();
        form.elements.opening.readOnly = movements.length > 0;
        render(projectCashFlow(openingBalance(form.elements.opening.value), movements));
        renderMovements();
        const remaining = movementList.querySelectorAll('button');
        (remaining[Math.min(index, remaining.length - 1)] ?? form.elements.date).focus();
        label(status,'removed');
      };
      row.append(label(document.createElement('span'),'moveRow',description),' ',remove);
      return row;
    }));
  }

  period.addEventListener('change', () => {
    if (movements.length) render(projectCashFlow(openingBalance(form.elements.opening.value), movements));
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!actor || !project) return;
    try {
      if (movements.length >= 100) throw new Error('У чернетці можна додати до 100 рухів.');
      const movement = {
        date: form.elements.date.value,
        direction: form.elements.direction.value,
        amountCents: parseLedgerAmount(form.elements.amount.value),
      };
      const rows = projectCashFlow(openingBalance(form.elements.opening.value), [...movements, movement]);
      movements.push(movement);
      dirty = true;
      edits++;
      compared?.replaceChildren();
      form.elements.opening.readOnly = true;
      form.elements.amount.value = '';
      render(rows);
      renderMovements();
      label(status,'draft');
    } catch (error) {
      if(error instanceof RangeError)label(status,'rangeError');
      else if(error.message==='У чернетці можна додати до 100 рухів.')label(status,'max');
      else plain(status,error.message);
    }
  });
  form.elements.opening.addEventListener('input', () => { dirty = true; edits++; compared?.replaceChildren(); });
  panel.querySelector('[data-clear]').addEventListener('click', () => {
    reset();
    dirty = true;
  });

  async function storeDraft(saving) {
    if (!actor || !project || busy) return;
    if (!saving && dirty && !window.confirm(translate('replace'))) return;
    const ticket = scope;
    const edit = edits;
    const movementEntry = () => JSON.stringify(['date','direction','amount'].map(name => form.elements[name].value));
    const entry = saving ? null : movementEntry();
    const current = () => scope === ticket;
    busy = true;
    load.disabled = save.disabled = true;
    try {
      label(status,saving?'saving':'loading');
      const { data, error } = saving
        ? await db.rpc('sbuild_save_cash_projection_draft', {
          p_project_id: project,
          p_expected_revision: revision,
          p_opening_cents: openingBalance(form.elements.opening.value),
          p_movements: [...movements],
        })
        : await db.rpc('sbuild_get_cash_projection_draft', { p_project_id: project }, { get: true });
      if (!current()) return;
      if (error?.code === '40001') {
        label(status,'stale');
        return;
      }
      if (error) throw new Error();
      if (saving) {
        if (!Number.isSafeInteger(data) || data < 1) throw new Error();
        revision = data;
        if (edit === edits) dirty = false;
        label(status,dirty?'savedDirty':'saved');
        return;
      }
      if (edit !== edits || entry !== movementEntry()) {
        label(status,'editedDuringLoad');
        return;
      }
      if (data === null) {
        label(status,'noSaved');
        return;
      }
      if (!Number.isSafeInteger(data.revision) || data.revision < 1 || !Number.isSafeInteger(data.opening_cents)
        || !Array.isArray(data.movements) || data.movements.length > 100) throw new Error();
      const rows = projectCashFlow(data.opening_cents, data.movements);
      reset();
      revision = data.revision;
      form.elements.opening.value = (data.opening_cents / 100).toFixed(2);
      form.elements.opening.readOnly = data.movements.length > 0;
      movements.push(...data.movements);
      render(rows);
      renderMovements();
      label(status,'opened');
    } catch {
      if (current()) label(status,saving?'saveError':'openError');
    } finally {
      if (current()) {
        busy = false;
        load.disabled = save.disabled = false;
      }
    }
  }
  if (compare) compare.onclick = async () => {
    if (!actor || !project || !revision || dirty || busy) {
      label(status,'needsSaved');
      return;
    }
    const ticket=scope, latest=revision, edit=edits;
    const current=()=>ticket===scope && latest===revision && edit===edits;
    compare.disabled=true;
    compared.replaceChildren();
    try {
      const {data,error}=await db.rpc('sbuild_compare_cash_projection_to_actual',{
        p_project_id:project,p_revision:revision,
      });
      if (!current()) return;
      if (error?.code==='40001') {
        label(status,'compareStale');
        return;
      }
      if (error || !Array.isArray(data) || data.length!==movements.length) throw Error();
      const seen=new Set();
      const comparison=data.map(result=>{
        const line=result?.line_number;
        const row=Number.isInteger(line)?movements[line-1]:null;
        if (!row || seen.has(line) || result.forecast_date!==row.date || result.direction!==row.direction ||
           result.amount_cents!==String(row.amountCents) || !['single','unmatched','ambiguous'].includes(result.status))
          throw Error();
        seen.add(line);
        const item=document.createElement('li');
        label(item,'moveRow',t=>({date:result.forecast_date,name:format(BigInt(result.amount_cents)),
          message:t('cashProjection.'+result.status)}));
        return item;
      });
      compared.replaceChildren(...comparison);
      label(status,'compareSafe');
    } catch { if (current()) { compared.replaceChildren(); label(status,'compareError'); } }
    finally { compare.disabled=false; }
  };
  load.onclick = () => void storeDraft(false);
  save.onclick = () => void storeDraft(true);
  return {
    setScope(nextActor, nextProject) {
      if (actor === nextActor && project === nextProject) return;
      actor = nextActor;
      project = nextProject;
      scope++;
      revision = 0;
      busy = false;
      load.disabled = save.disabled = false;
      panel.hidden = !actor || !project;
      panel.open = false;
      reset();
    },
  };
}
