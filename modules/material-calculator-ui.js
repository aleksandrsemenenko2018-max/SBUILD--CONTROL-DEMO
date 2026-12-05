import { calculateMaterial, materialCalculators, materialRequestOptions } from './material-calculator.js';

export function mountMaterialCalculator() {
  const form = document.getElementById('materialCalculatorForm');
  const fields = document.getElementById('materialCalculatorFields');
  const result = document.getElementById('materialCalculatorResult');
  const guidance = document.getElementById('materialCalculatorGuidance');
  const choices = document.getElementById('materialCalculatorRequestChoices');
  const mode = document.getElementById('materialCalculatorRequestMode');
  const transfer = document.getElementById('materialCalculatorTransfer');
  const request = document.getElementById('matRequestForm');
  const draftStatus = document.getElementById('matRequestDraftStatus');
  const zone = document.getElementById('matZone');
  const kind = form.elements.kind;
  const format = new Intl.NumberFormat('uk-UA', { maximumSignificantDigits: 10 });
  const requestFormat = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 3 });
  let draftOptions = [];

  for (const [value, calculator] of Object.entries(materialCalculators)) {
    kind.add(new Option(calculator.label, value));
  }

  function clearResult() {
    result.textContent = '';
    draftOptions = [];
    mode.replaceChildren();
    choices.classList.add('hidden');
  }

  function renderFields() {
    fields.replaceChildren();
    clearResult();
    const calculator = materialCalculators[kind.value];
    guidance.textContent = calculator.guidance ?? '';
    guidance.hidden = !calculator.guidance;
    for (const { name, label, whole } of calculator.fields) {
      const container = document.createElement('label');
      const input = document.createElement('input');
      input.name = name;
      input.type = 'number';
      input.min = whole ? '1' : '0';
      input.step = whole ? '1' : 'any';
      input.required = true;
      container.append(label, input);
      fields.append(container);
    }
  }

  function draftQuantity(option) {
    return requestFormat.format(option.quantity) + ' ' + option.unit;
  }

  kind.addEventListener('change', renderFields);
  form.addEventListener('input', event => {
    if (event.target !== mode) clearResult();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    clearResult();
    try {
      const calculation = calculateMaterial(kind.value, Object.fromEntries(new FormData(form)));
      const { quantity, unit, packageCount, packageUnit } = calculation;
      const packages = packageCount === null ? '' : '. До закупівлі: ' + format.format(packageCount) + ' ' + packageUnit;
      result.textContent = 'Потрібно: ' + format.format(quantity) + ' ' + unit + packages;
      draftOptions = materialRequestOptions(kind.value, calculation);
      for (const option of draftOptions) {
        const basis = option.id === 'packaged' ? 'Цілі пакування' : 'Розрахована потреба';
        mode.add(new Option(basis + ' · ' + draftQuantity(option), option.id));
      }
      choices.classList.remove('hidden');
    } catch (error) {
      result.textContent = [result.textContent, error.message].filter(Boolean).join(' ');
    }
  });

  transfer.addEventListener('click', () => {
    const draft = draftOptions.find(option => option.id === mode.value);
    if (!draft) return;
    const { material, unit, qty } = request.elements;
    const replace = [material, unit, qty].some(input => input.value.trim())
      ? ' Матеріал, кількість та одиницю в поточній чернетці буде замінено.' : '';
    if (!window.confirm('Перенести в чернетку: ' + draft.material + ' · ' + draftQuantity(draft) + '?' + replace)) return;

    material.value = draft.material;
    unit.value = draft.unit;
    qty.value = String(draft.quantity);
    zone.value = '';
    document.getElementById('sbuildMaterials').open = true;
    draftStatus.textContent = 'Чернетку заповнено. Уточніть матеріал, перевірте об’єкт, оберіть зону та вкажіть вид робіт перед надсиланням.';
    material.focus();
  });

  request.addEventListener('reset', () => { draftStatus.textContent = ''; });
  renderFields();
  return {
    reset() {
      form.reset();
      renderFields();
      request.reset();
      zone.value = '';
    }
  };
}
