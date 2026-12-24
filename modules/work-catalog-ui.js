import { localizedUi } from './app-language.js';
import { getCatalogWork, listWorkSpecialties, measurePanelBreakers, searchWorkCatalog } from './work-catalog.js';

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function quantityInput(row, ui, key, parameters) {
  const wrapper = element('label');
  const caption = element('span');
  ui.text(caption,key,parameters);
  wrapper.append(caption);
  const input = element('input');
  input.inputMode = 'numeric';
  input.maxLength = 9;
  wrapper.append(input);
  row.append(wrapper);
  return input;
}

export function mountWorkCatalog({ panel, getScope, onApply }) {
  panel.innerHTML = `
    <h3><span data-work-ui="title"></span></h3>
    <label><span data-work-ui="search"></span><input type="search" data-work-search maxlength="120"></label>
    <label><span data-work-ui="specialty"></span><select data-work-specialty></select></label>
    <p data-work-status role="status"></p>
    <div data-work-results></div>
    <details data-breaker-counter>
      <summary><span data-work-ui="counter"></span></summary>
      <label><span data-work-ui="mode"></span><select data-breaker-mode></select></label>
      <div data-breaker-groups></div>
      <button type="button" data-breaker-add><span data-work-ui="add"></span></button>
      <button type="button" data-breaker-calculate><span data-work-ui="calculate"></span></button>
      <output data-breaker-preview></output>
      <p data-breaker-status role="status"></p>
      <button type="button" data-breaker-apply disabled><span data-work-ui="apply"></span></button>
    </details>
  `;
  const ui = localizedUi(panel.ownerDocument, 'workCatalogUi');
  for (const node of panel.querySelectorAll('[data-work-ui]')) ui.text(node,node.getAttribute('data-work-ui'));
  const label = (tag,key,parameters) => { const node = element(tag); ui.text(node,key,parameters); return node; };
  const search = panel.querySelector('[data-work-search]');
  const specialty = panel.querySelector('[data-work-specialty]');
  const list = panel.querySelector('[data-work-results]');
  const searchStatus = panel.querySelector('[data-work-status]');
  const mode = panel.querySelector('[data-breaker-mode]');
  const groups = panel.querySelector('[data-breaker-groups]');
  const add = panel.querySelector('[data-breaker-add]');
  const calculate = panel.querySelector('[data-breaker-calculate]');
  const output = panel.querySelector('[data-breaker-preview]');
  const counterStatus = panel.querySelector('[data-breaker-status]');
  const apply = panel.querySelector('[data-breaker-apply]');
  const modes = getCatalogWork('electrical.breaker-count').quantityModes;
  const inputs = [];
  const operationAmounts = new Map();
  let scope = null;
  let preview = null;
  let pending = null;

  specialty.add(ui.option('all',''));
  for (const row of listWorkSpecialties()) specialty.add(new Option(row.label,row.id));
  mode.add(ui.option('pickMode',''));
  for (const option of modes) mode.add(ui.option(option.id,option.id));

  function renderWork() {
    const renderedScope = scope;
    const hits = searchWorkCatalog({ specialtyId: specialty.value || null,query:search.value });
    list.replaceChildren(...hits.map(work => {
      const card = element('article');
      card.append(element('h4',work.label));
      if (work.operationIds.length) {
        const operations = element('ul');
        operations.append(...work.operationIds.map(id => element('li',getCatalogWork(id).label)));
        card.append(label('p','operations'),operations);
      }
      if (work.unit) {
        const discrete = ['шт', 'комплект', 'полюс'].includes(work.unit);
        const count = quantityInput(card, ui, 'amount', { unit:work.unit });
        const draftKey = renderedScope && JSON.stringify([
          renderedScope.actor, renderedScope.projectId, renderedScope.zoneId, work.id
        ]);
        count.value = operationAmounts.get(draftKey) ?? '';
        count.oninput = () => {
          if (!draftKey || !sameScope(renderedScope,readScope())) return;
          if (count.value) operationAmounts.set(draftKey,count.value);
          else operationAmounts.delete(draftKey);
        };
        if (!discrete) {
          count.inputMode = 'decimal';
          count.maxLength = 13;
        }
        const use = label('button','transfer');
        use.type = 'button';
        const feedback = element('p');
        feedback.setAttribute('role','status');
        use.onclick = () => {
          sync();
          if (!sameScope(renderedScope,scope)) return;
          if (!scope) {
            ui.text(feedback,'pickScope');
            return;
          }
          const text = count.value.trim();
          const format = discrete ? /^[1-9][0-9]{0,8}$/ : /^\d{1,9}(?:[.,]\d{1,3})?$/;
          const quantity = Number(text.replace(',', '.'));
          if (!format.test(text) || quantity <= 0) {
            ui.text(feedback,discrete ? 'positiveInteger' : 'positiveDecimal');
            return;
          }
          const applied = onApply({ ...scope, description:work.label, unit:work.unit, quantity });
          if (applied) ui.text(feedback,'transferred'); else ui.clear(feedback);
        };
        card.append(use, feedback);
      }
      if (work.inspectionSteps.length) {
        const checklist = element('details');
        checklist.append(label('summary','quality'));
        const items = element('ol');
        items.append(...work.inspectionSteps.map(step => element('li',step.label)));
        checklist.append(items);
        card.append(checklist);
      }
      return card;
    }));
    if (hits.length) ui.clear(searchStatus); else ui.text(searchStatus,'noResults');
  }

  function readScope() {
    const current = getScope();
    return current?.actor && current.projectId && current.zoneId
      ? { actor:current.actor,projectId:current.projectId,zoneId:current.zoneId } : null;
  }

  function sameScope(left,right) {
    return left === right || Boolean(left && right && left.actor === right.actor &&
      left.projectId === right.projectId && left.zoneId === right.zoneId);
  }

  function invalidate() {
    preview = null;
    ui.clear(output);
    ui.clear(counterStatus);
    apply.disabled = true;
  }

  function sync() {
    const current = readScope();
    if (!sameScope(scope,current)) {
      scope = current;
      pending = null;
      invalidate();
      renderWork();
    }
  }

  function updateGroups() {
    add.disabled = inputs.length >= 50;
    for (const [index,row] of inputs.entries()) {
      ui.text(row.container.querySelector('legend'),'group',{count:index+1});
      row.poles.disabled = mode.value !== 'poles';
      row.remove.disabled = inputs.length === 1;
    }
    invalidate();
  }

  function appendGroup() {
    const container = element('fieldset');
    container.append(element('legend'));
    const count = quantityInput(container,ui,'deviceCount');
    const poles = quantityInput(container,ui,'polesPerDevice');
    const remove = label('button','remove');
    remove.type = 'button';
    const row = { container,count,poles,remove };
    remove.onclick = () => {
      if (inputs.length <= 1) return;
      inputs.splice(inputs.indexOf(row),1);
      container.remove();
      updateGroups();
    };
    count.oninput = poles.oninput = invalidate;
    container.append(remove);
    inputs.push(row);
    groups.append(container);
    updateGroups();
  }

  const integer = raw => /^\d{1,9}$/.test(raw.trim()) ? Number(raw) : null;
  calculate.onclick = () => {
    sync();
    invalidate();
    try {
      const measurement = measurePanelBreakers({ mode:mode.value,deviceGroups:inputs.map(row => ({
        deviceCount:integer(row.count.value),polesPerDevice:integer(row.poles.value),
      })) });
      preview = { ...measurement,scope };
      ui.text(output,measurement.mode === 'poles' ? 'previewPoles' : 'previewDevices',{quantity:measurement.quantity,count:measurement.deviceCount});
      if (!scope) ui.text(counterStatus,'pickReportScope');
      apply.disabled = !scope || Boolean(pending);
    } catch {
      ui.text(counterStatus,'invalidGroups');
    }
  };

  apply.onclick = async () => {
    const calculation = preview;
    if (!calculation?.scope || pending || !sameScope(calculation.scope,readScope())) {
      sync();
      return;
    }
    const ticket = {};
    pending = ticket;
    apply.disabled = true;
    try {
      const result = await onApply({
        ...calculation.scope,
        description: calculation.mode === 'devices' ? 'Облік автоматів за штуками' : 'Облік автоматів за полюсами',
        quantity: calculation.quantity,unit:calculation.unit,
      });
      if (pending !== ticket || preview !== calculation || !sameScope(calculation.scope,readScope())) return;
      if (result === false) throw new Error('The report draft refused the quantity');
      invalidate();
      ui.text(counterStatus,'quantityTransferred');
    } catch {
      if (pending === ticket && preview === calculation && sameScope(calculation.scope,readScope())) {
        ui.text(counterStatus,'transferFailed');
      }
    } finally {
      if (pending === ticket) {
        pending = null;
        apply.disabled = !preview?.scope || !sameScope(preview.scope,readScope());
      }
    }
  };

  function reset() {
    scope = readScope();
    pending = null;
    operationAmounts.clear();
    search.value = specialty.value = mode.value = '';
    inputs.length = 0;
    groups.replaceChildren();
    appendGroup();
    renderWork();
  }

  search.oninput = specialty.onchange = renderWork;
  mode.onchange = updateGroups;
  add.onclick = () => { if (inputs.length < 50) appendGroup(); };
  // A local search or quantity Enter key must not implicitly submit a parent report form.
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input,select')) event.preventDefault();
  });
  reset();
  return { sync,reset };
}
