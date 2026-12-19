import { getCatalogWork, listWorkSpecialties, measurePanelBreakers, searchWorkCatalog } from './work-catalog.js';

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function quantityInput(row, label) {
  const wrapper = element('label',label);
  const input = element('input');
  input.inputMode = 'numeric';
  input.maxLength = 9;
  wrapper.append(input);
  row.append(wrapper);
  return input;
}

export function mountWorkCatalog({ panel, getScope, onApply }) {
  panel.innerHTML = `
    <h3>Довідник будівельних робіт</h3>
    <label>Пошук роботи<input type="search" data-work-search maxlength="120"></label>
    <label>Спеціальність<select data-work-specialty></select></label>
    <p data-work-status role="status"></p>
    <div data-work-results></div>
    <details data-breaker-counter>
      <summary>Облік автоматів за штуками або полюсами</summary>
      <label>Спосіб підрахунку<select data-breaker-mode></select></label>
      <div data-breaker-groups></div>
      <button type="button" data-breaker-add>Додати групу автоматів</button>
      <button type="button" data-breaker-calculate>Порахувати автомати</button>
      <output data-breaker-preview></output>
      <p data-breaker-status role="status"></p>
      <button type="button" data-breaker-apply disabled>Перенести кількість у чернетку</button>
    </details>
  `;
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

  specialty.add(new Option('Усі спеціальності',''));
  for (const row of listWorkSpecialties()) specialty.add(new Option(row.label,row.id));
  mode.add(new Option('Оберіть спосіб підрахунку',''));
  for (const option of modes) mode.add(new Option(option.label,option.id));

  function renderWork() {
    const renderedScope = scope;
    const hits = searchWorkCatalog({ specialtyId: specialty.value || null,query:search.value });
    list.replaceChildren(...hits.map(work => {
      const card = element('article');
      card.append(element('h4',work.label));
      if (work.operationIds.length) {
        const operations = element('ul');
        operations.append(...work.operationIds.map(id => element('li',getCatalogWork(id).label)));
        card.append(element('p','Окремі роботи в довіднику'),operations);
      }
      if (work.unit) {
        const discrete = ['шт', 'комплект', 'полюс'].includes(work.unit);
        const count = quantityInput(card, 'Обсяг, ' + work.unit);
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
        const use = element('button', 'Перенести операцію в чернетку');
        use.type = 'button';
        const feedback = element('p');
        feedback.setAttribute('role','status');
        use.onclick = () => {
          sync();
          if (!sameScope(renderedScope,scope)) return;
          if (!scope) {
            feedback.textContent = 'Спочатку виберіть об’єкт і зону звіту.';
            return;
          }
          const text = count.value.trim();
          const format = discrete ? /^[1-9][0-9]{0,8}$/ : /^\d{1,9}(?:[.,]\d{1,3})?$/;
          const quantity = Number(text.replace(',', '.'));
          if (!format.test(text) || quantity <= 0) {
            feedback.textContent = discrete ? 'Введіть додатну цілу кількість.' : 'Введіть додатний обсяг до трьох десяткових знаків.';
            return;
          }
          const applied = onApply({ ...scope, description:work.label, unit:work.unit, quantity });
          feedback.textContent = applied ? 'Операцію перенесено в чернетку. Звіт ще не надіслано.' : '';
        };
        card.append(use, feedback);
      }
      if (work.inspectionSteps.length) {
        const checklist = element('details');
        checklist.append(element('summary','Контроль якості'));
        const items = element('ol');
        items.append(...work.inspectionSteps.map(step => element('li',step.label)));
        checklist.append(items);
        card.append(checklist);
      }
      return card;
    }));
    searchStatus.textContent = hits.length ? '' : 'Робіт за цим запитом не знайдено.';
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
    output.value = '';
    counterStatus.textContent = '';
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
      row.container.querySelector('legend').textContent = 'Група ' + (index + 1);
      row.poles.disabled = mode.value !== 'poles';
      row.remove.disabled = inputs.length === 1;
    }
    invalidate();
  }

  function appendGroup() {
    const container = element('fieldset');
    container.append(element('legend'));
    const count = quantityInput(container,'Кількість автоматів');
    const poles = quantityInput(container,'Полюсів в одному автоматі');
    const remove = element('button','Видалити групу');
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
      output.value = (measurement.mode === 'poles' ? 'Полюсів: ' + measurement.quantity : measurement.quantity + ' шт') +
        ' · автоматів: ' + measurement.deviceCount;
      if (!scope) counterStatus.textContent = 'Оберіть об’єкт і зону у формі звіту, щоб перенести кількість.';
      apply.disabled = !scope || Boolean(pending);
    } catch {
      counterStatus.textContent = 'Оберіть спосіб підрахунку та введіть додатні цілі значення для кожної групи.';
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
      counterStatus.textContent = 'Кількість перенесено в чернетку. Звіт ще не надіслано.';
    } catch {
      if (pending === ticket && preview === calculation && sameScope(calculation.scope,readScope())) {
        counterStatus.textContent = 'Не вдалося перенести кількість у чернетку.';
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
