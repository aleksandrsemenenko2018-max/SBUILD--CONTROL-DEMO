import { calculateMaterial, materialCalculators, materialRequestOptions } from './material-calculator.js';
import { stageMaterialRequestDraft } from './material-request-draft.js';
import { localizedUi } from './app-language.js';

// Match canonical field labels, not input names that have different meanings by calculator.
const fieldLabelKeys = Object.freeze({
  "Площа, м²": 'area',
  "Товщина шару, мм": 'thickness',
  "Витрата за даними виробника, кг/м² на 1 мм": 'consumption',
  "Маса мішка, кг": 'bagWeight',
  "Чиста площа покриття, м²": 'netSurface',
  "Кількість шарів": 'coats',
  "Об’єм одного паковання, л": 'volumePackage',
  "Довжина траси, м": 'routeLength',
  "Довжина перегородки, мм": 'wallLengthMm',
  "Довжина повної стійки за проєктом, мм": 'studLengthMm',
  "Найбільший крок між осями стійок за проєктом, мм": 'studSpacingMm',
  "Ребра: довжина в мм; кількість (один запис на рядок)": 'edges',
  "Довжина планки, мм": 'stockLength',
  "Планок в одному пакованні (1 для поштучної закупівлі)": 'cornerPackage',
  "Втрати від одного пропилу, мм (0 за відсутності)": 'sawKerf',
  "Залишки: 0 — не використовувати, 1 — дозволені для цього профілю": 'reuseOffcuts',
  "Ширина стіни, мм": 'wallWidth',
  "Висота стіни, мм": 'wallHeight',
  "Ширина листа, мм": 'sheetWidth',
  "Довжина листа, мм": 'sheetLength',
  "Кількість шарів на одній стороні": 'wallLayers',
  "Зміщення стиків уздовж листа між сусідніми смугами, мм": 'rowStagger',
  "Зміщення уздовж листа між шарами, мм": 'layerStagger',
  "Зміщення поперек листа між шарами, мм": 'crossStagger',
  "Довжина профілю за схемою монтажу, м/м²": 'profileRate',
  "Довжина одного профілю, м": 'profilePackage',
  "Довжина стіни, мм": 'straightWallLength',
  "Довжина стійки за висотою стіни, мм": 'straightStudLength',
  "Відстань від лівої крайньої стійки до осі стійки прорізу, мм": 'leftSpan',
  "Відстань між осями стійок прорізу, мм": 'doorSpan',
  "Довжина короткої стійки над перемичкою за проєктом, мм": 'shortStudLength',
  "Розрив нижньої напрямної в дверному прорізі, мм": 'floorGap',
  "Довжина заготовки перемички, мм (0 для іншого профілю)": 'headerLength',
  "Прорізи: 5 значень через крапку з комою": 'openings',
  "Підсилення: 3 значення через крапку з комою": 'reinforcement',
  "Горизонтальна довжина по лінії монтажу, м": 'windowWidth',
  "Вертикальна довжина по лінії монтажу, м": 'windowHeight',
  "Кількість горизонтальних боків з профілем (1 або 2)": 'horizontalSides',
  "Кількість однакових прорізів": 'windows',
  "Ширина ділянки поперек рядів, мм": 'hangerWidth',
  "Довжина ділянки вздовж рядів, мм": 'hangerLength',
  "Відступ першого ряду від лівого краю, мм": 'leftOffset',
  "Відступ останнього ряду від правого краю, мм": 'rightOffset',
  "Відступ першого підвісу від початку ряду, мм": 'startOffset',
  "Відступ останнього підвісу від кінця ряду, мм": 'endOffset',
  "Найбільший крок між рядами за проєктом, мм": 'maxRowGap',
  "Найбільший крок підвісів уздовж ряду за проєктом, мм": 'maxHangerGap',
  "Анкерів на один підвіс за проєктом": 'anchorsPerHanger',
  "Кількість кріплень за схемою монтажу, шт./м²": 'fastenerRate',
  "Кількість у пакованні, шт.": 'fastenerPackage',
  "Витрата фарби на один шар, мл/м²": 'paintVolumeRate',
  "Площа покриття одним кілограмом за один шар, м²/кг": 'paintMassRate',
  "Маса одного паковання, кг": 'massPackage',
  "Сумарна витрата готової ґрунтівки, л/м²": 'primerRate',
  "Сумарна витрата на всі шари, кг/м²": 'waterproofRate',
  "Чиста площа облицювання, м²": 'tileArea',
  "Фактична довжина плитки, мм": 'tileLength',
  "Фактична ширина плитки, мм": 'tileWidth',
  "Плиток у коробці, шт.": 'tilePackage',
  "Площа облицювання, м²": 'groutArea',
  "Витрата сухої суміші за технічним листом, кг/м²": 'groutRate',
  "Маса паковання, кг": 'groutPackage',
  "Розмір ділянки поперек смуг, мм": 'spanWidth',
  "Довжина смуги з припусками, мм": 'stripLength',
  "Ширина рулону, мм": 'rollWidth',
  "Довжина рулону, мм": 'rollLength',
  "Боковий нахлест за проєктом, мм": 'sideOverlap',
  "Товщина шару, понад 2 і до 40 мм включно": 'screedThickness',
  "Площа бетонування, м²": 'concreteArea',
  "Проєктна товщина, мм": 'concreteThickness',
  "Напруга на початку кола, В": 'voltage',
  "Потрібний струм, А": 'current',
  "Граничне падіння напруги за проєктом, %": 'maxDropPercent',
  "Варіанти: переріз, мм²; допустимий струм, А; повний опір, Ом": 'candidates',
  "Кількість кабелів на трасі": 'runs',
});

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
    const option = new Option(calculator.label, value);
    ui.text(option, 'kind.' + value);
    kind.add(option);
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
      const caption = document.createElement('span');
      const key = fieldLabelKeys[label];
      if (key) ui.text(caption, 'field.' + key);
      else ui.plain(caption, label);
      container.append(caption, input);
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
      const details = translate => {
        let tail = '';
        if (cutPlan) tail += translate('materialCalc.cutPlan', {
          quantity: format.format(cutPlan.strips), count: format.format(cutPlan.stripsWithReserve), total: format.format(cutPlan.cutsPerRoll)
        });
        if (layout) {
          tail += translate('materialCalc.layoutBase', {quantity: format.format(layout.sheets)});
          const preview = layout.layers.slice(0, 2).map((strips, index) => translate('materialCalc.layoutLayer', {
            count: index + 1,
            message: strips.slice(0, 3).map(strip => translate('materialCalc.layoutStrip', {
              quantity: format.format(strip.start),
              message: strip.joints.slice(0, 4).map(joint => format.format(joint) + ' мм').join(', ') || translate('materialCalc.layoutNoJoints')
            })).join(' / ')
          }));
          tail += translate('materialCalc.layoutPreview', {message: preview.join(' · ')});
        }
        if (hangerGrid) {
          const {rows, perRow} = hangerGrid;
          tail += translate('materialCalc.hangerGrid', {count: format.format(rows.positions), quantity: format.format(perRow.positions), start: format.format(rows.gap), end: format.format(perRow.gap)});
        }
        return tail;
      };
      if (items) {
        const rawItems = items.map(item => item.material + ' · ' + format.format(item.quantity) + ' ' + item.unit).join(' / ');
        if (cutPlan || layout || hangerGrid) ui.text(result, 'itemsResult', translate => ({message: rawItems + details(translate)}));
        else ui.plain(result, rawItems);
      } else ui.text(result, 'required', translate => ({
        quantity: format.format(quantity), unit,
        message: (packageCount == null ? '' : translate('materialCalc.packages', {quantity: format.format(packageCount), unit: packageUnit})) + (coveragePerBag === undefined ? '' : translate('materialCalc.coverage', {quantity: format.format(coveragePerBag)})) + details(translate)
      }));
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
