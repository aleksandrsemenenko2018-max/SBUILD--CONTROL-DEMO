import { calculateMaterial, materialCalculators, materialRequestOptions } from './material-calculator.js';
import { stageMaterialRequestDraft } from './material-request-draft.js';
import { localizedUi } from './app-language.js';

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
  const ui = localizedUi(document, 'materialCalc');
  let draftOptions = [];

  for (const [value, calculator] of Object.entries(materialCalculators)) {
    kind.add(new Option(calculator.label, value));
  }

  function clearResult() {
    ui.clear(result);
    draftOptions = [];
    mode.replaceChildren();
    choices.classList.add('hidden');
  }

  function renderFields() {
    fields.replaceChildren();
    clearResult();
    const calculator = materialCalculators[kind.value];
    guidance.textContent = calculator.guidance ?? '';
    if (calculator.source) {
      const source = document.createElement('a');
      source.href = calculator.source;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      ui.text(source, 'source');
      guidance.append(' ', source);
    }
    guidance.hidden = !calculator.guidance;
    for (const { name, label, whole, nonnegative, multiline, optional, placeholder } of calculator.fields) {
      const container = document.createElement('label');
      const input = document.createElement(multiline ? 'textarea' : 'input');
      input.name = name;
      input.required = !optional;
      if (multiline) {
        input.rows = 3;
        input.placeholder = placeholder;
      } else {
        input.type = 'number';
        input.min = whole && !nonnegative ? '1' : '0';
        input.step = whole ? '1' : 'any';
      }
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
      if (calculation.cableAssessment) {
        const { selected, rows } = calculation.cableAssessment;
        result.textContent = selected === null ? 'Жоден варіант не відповідає обом введеним межам.'
          : 'Найменший переріз, що відповідає введеним межам: ' + format.format(selected) + ' мм².';
        for (const row of rows) {
          const failed = [!row.meetsCurrent ? 'струм' : '', !row.meetsDrop ? 'падіння напруги' : ''].filter(Boolean);
          result.append(' ' + format.format(row.section) + ' мм² · межа струму ' + format.format(row.maximumCurrent) +
            ' А · потужність на навантаженні за цього струму ' + format.format(row.loadPowerAtLimit) +
            ' Вт · падіння за потрібного струму ' + format.format(row.dropAtDemand) + ' В' +
            (failed.length ? ' · перевищено: ' + failed.join(', ') : '') + '.');
        }
        return;
      }
      const { quantity, unit, packageCount, packageUnit, cutPlan, coveragePerBag, items, layout, hangerGrid } = calculation;
      const packages = packageCount == null ? '' : '. До закупівлі: ' + format.format(packageCount) + ' ' + packageUnit;
      const coverage = coveragePerBag === undefined ? ''
        : '. Покриття одним мішком без запасу: ' + format.format(coveragePerBag) + ' м²';
      result.textContent = items
        ? items.map(item => item.material + ' · ' + format.format(item.quantity) + ' ' + item.unit).join(' / ')
        : 'Потрібно: ' + format.format(quantity) + ' ' + unit + packages + coverage;
      if (!items && !cutPlan && !layout && !hangerGrid) {
        ui.text(result, 'required', translate => ({
          quantity: format.format(quantity), unit,
          message: (packageCount == null ? '' : translate('materialCalc.packages', {
            quantity: format.format(packageCount), unit: packageUnit
          })) + (coveragePerBag === undefined ? '' : translate('materialCalc.coverage', {
            quantity: format.format(coveragePerBag)
          }))
        }));
      }
      if (cutPlan) {
        result.textContent += '. Основні смуги: ' + format.format(cutPlan.strips) +
          '. Смуги із запасом: ' + format.format(cutPlan.stripsWithReserve) +
          '. Цілі смуги з рулону: ' + format.format(cutPlan.cutsPerRoll) + '.';
      }
      if (layout) {
        result.append('. Без запасу: ' + format.format(layout.sheets) + ' шт.');
        const preview = layout.layers.slice(0, 2).map((strips, index) => 'Шар ' + (index + 1) + ': ' +
          strips.slice(0, 3).map(strip => 'смуга +' + format.format(strip.start) + ' мм, стики ' +
            (strip.joints.slice(0, 4).map(joint => format.format(joint) + ' мм').join(', ') || 'відсутні')).join(' / '));
        result.append(' Перші смуги та стики від краю: ' + preview.join(' · '));
      }
      if (hangerGrid) {
        const { rows, perRow } = hangerGrid;
        result.append(' Рядів: ' + format.format(rows.positions) + '. Підвісів у ряду: ' +
          format.format(perRow.positions) + '. Розрахункові кроки між точками (мм): ' +
          format.format(rows.gap) + ' поперек, ' + format.format(perRow.gap) + ' уздовж.');
      }
      draftOptions = materialRequestOptions(kind.value, calculation);
      for (const option of draftOptions) {
        if (items) mode.add(new Option(option.material + ' · ' + draftQuantity(option), option.id));
        else {
          const choice = new Option('', option.id);
          ui.text(choice, option.id === 'packaged' ? 'basisPackaged' : 'basisRequired', { quantity: draftQuantity(option) });
          mode.add(choice);
        }
      }
      choices.classList.remove('hidden');
    } catch (error) {
      ui.plain(result, [result.textContent, error.message].filter(Boolean).join(' '));
    }
  });

  transfer.addEventListener('click', () => {
    const draft = draftOptions.find(option => option.id === mode.value);
    if (!draft) return;
    stageMaterialRequestDraft(draft);
  });

  request.addEventListener('reset', () => localizedUi(document, 'materialDraftCopy').clear(draftStatus));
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
