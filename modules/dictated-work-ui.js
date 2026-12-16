import { prepareDictatedWork } from './dictated-work-preview.js';

import { reportUnits as units } from './report-draft.js';
const locale = 'uk-UA';
const issues = {
  structure_unknown: 'Уточніть зону, роботу й обсяг окремо.',
  zone_ambiguous: 'Є кілька зон із такою назвою.',
  zone_unknown: 'Зону не знайдено в поточному об’єкті.',
  work_missing: 'Вкажіть опис роботи.',
  catalog_ambiguous: 'Є кілька точних позицій каталогу.',
  catalog_unit_mismatch: 'Одиниця відрізняється від даних каталогу.',
  catalog_unknown: 'Точної позиції каталогу не знайдено.',
  quantity_unrecognized: 'Уточніть обсяг.',
  unit_unrecognized: 'Виберіть одиницю.',
};

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function options(select, values, placeholder, selected = select.value) {
  select.replaceChildren(new Option(placeholder,''), ...values.map(({ id, label }) => new Option(label,id)));
  if (values.some(value => value.id === selected)) select.value = selected;
}

function field(row, label, control) {
  const wrapper = element('label',label);
  control.setAttribute('aria-label',label);
  wrapper.append(control);
  row.append(wrapper);
  return control;
}

export function mountDictatedWorkPreview({ panel, getScope, onApply, maxLines = 20 }) {
  panel.innerHTML = `
    <h3>Чернетка з диктування</h3>
    <label>Український текст робіт<textarea data-transcript maxlength="12000"></textarea></label>
    <p>Один рядок на роботу: зона | опис | обсяг з одиницею.</p>
    <button type="button" data-start-local>Увімкнути локальне диктування</button>
    <button type="button" data-stop-local hidden>Зупинити диктування</button>
    <button type="button" data-parse>Розібрати текст</button>
    <p data-dictated-status role="status"></p>
    <div data-dictated-lines></div>
    <div data-dictated-apply hidden>
      <label><input type="checkbox" data-confirm>Підтверджую перевірені рядки</label>
      <button type="button" data-apply>Перенести в чернетку</button>
    </div>
  `;
  const transcript = panel.querySelector('[data-transcript]');
  const start = panel.querySelector('[data-start-local]');
  const stop = panel.querySelector('[data-stop-local]');
  const parse = panel.querySelector('[data-parse]');
  const status = panel.querySelector('[data-dictated-status]');
  const target = panel.querySelector('[data-dictated-lines]');
  const actions = panel.querySelector('[data-dictated-apply]');
  const confirm = panel.querySelector('[data-confirm]');
  const apply = panel.querySelector('[data-apply]');
  let context = null;
  let rows = [];
  let audio = null;
  let application = null;

  function current(expected) {
    const next = getScope();
    return expected && context === expected && next?.actor === expected.actor && next?.projectId === expected.projectId;
  }

  function emptyPreview() {
    rows = [];
    target.replaceChildren();
    confirm.checked = false;
    actions.hidden = true;
    apply.disabled = true;
  }

  function clearAudio() {
    const previous = audio;
    audio = null;
    start.disabled = false;
    stop.hidden = true;
    stop.disabled = false;
    try { previous?.recognizer?.abort(); } catch {}
  }

  function reset() {
    context = null;
    application = null;
    clearAudio();
    emptyPreview();
    transcript.value = '';
    transcript.disabled = parse.disabled = confirm.disabled = false;
    status.textContent = '';
    panel.hidden = true;
  }

  function zones(scope) {
    return (scope.zones || []).filter(zone => zone?.id && zone.project_id === scope.projectId)
      .map(zone => ({ id: zone.id, label: zone.path || zone.name }));
  }

  function catalog(scope, zone, unit) {
    const inScope = (scope.catalog || []).filter(item => item?.id && item.project_id === scope.projectId
      && (item.zone_id == null || item.zone_id === zone) && (item.unit == null || item.unit === unit));
    return [...new Map(inScope.map(item => [item.id,item])).values()];
  }

  function updateRowChoices(row, scope, selected) {
    const choices = row.zone.value && row.unit.value ? catalog(scope,row.zone.value,row.unit.value) : [];
    options(row.catalog, choices.map(item => ({ id: item.id, label: item.label || item.name })),
      'Без прив’язки до каталогу', selected);
  }

  function invalidateConfirmation() {
    confirm.checked = false;
    apply.disabled = true;
  }

  function sync() {
    const scope = getScope();
    if (!scope?.actor || !scope.projectId) { reset(); return; }
    if (context?.actor !== scope.actor || context.projectId !== scope.projectId) {
      reset();
      context = { actor: scope.actor, projectId: scope.projectId };
    } else if (rows.length && !application) {
      for (const row of rows) {
        options(row.zone,zones(scope),'Оберіть зону');
        updateRowChoices(row,scope);
      }
      invalidateConfirmation();
    }
    panel.hidden = false;
  }

  function rowFrom(line, scope) {
    const wrapper = element('fieldset');
    wrapper.append(element('legend','Робота ' + line.line),element('p',line.source));
    if (line.issues.length) wrapper.append(element('p',line.issues.map(issue => issues[issue]).join(' ')));
    const zone = field(wrapper,'Зона',element('select'));
    const description = field(wrapper,'Опис роботи',element('input'));
    const amount = field(wrapper,'Обсяг',element('input'));
    const unit = field(wrapper,'Одиниця',element('select'));
    const catalogSelect = field(wrapper,'Позиція каталогу',element('select'));
    amount.inputMode = 'decimal';
    description.maxLength = 150;
    description.value = line.workText;
    amount.value = line.quantity === null ? line.quantityText : String(line.quantity);
    options(zone,zones(scope),'Оберіть зону',line.zoneId);
    options(unit,units.map(value => ({ id: value,label: value })),'Оберіть одиницю',line.unit);
    const row = { wrapper, zone, description, amount, unit, catalog: catalogSelect };
    updateRowChoices(row,scope,line.catalogId);

    const scopeChanged = () => {
      if (current(context)) updateRowChoices(row,getScope());
      invalidateConfirmation();
    };
    zone.onchange = unit.onchange = scopeChanged;
    description.oninput = () => {
      catalogSelect.value = '';
      invalidateConfirmation();
    };
    amount.oninput = invalidateConfirmation;
    catalogSelect.onchange = () => {
      if (current(context) && catalogSelect.value) {
        const chosen = catalog(getScope(),zone.value,unit.value).find(item => item.id === catalogSelect.value);
        if (chosen) description.value = chosen.name;
      }
      invalidateConfirmation();
    };
    return row;
  }

  transcript.oninput = () => { emptyPreview(); status.textContent = ''; };
  parse.onclick = () => {
    sync();
    if (!current(context) || application) return;
    emptyPreview();
    try {
      const scope = getScope();
      const preview = prepareDictatedWork(transcript.value,scope);
      rows = preview.lines.map(line => rowFrom(line,scope));
      target.replaceChildren(...rows.map(row => row.wrapper));
      actions.hidden = rows.length === 0;
      status.textContent = rows.length ? 'Перевірте кожен рядок перед перенесенням.' : 'Введіть або продиктуйте роботи.';
    } catch {
      status.textContent = 'Не вдалося розібрати текст. Скоротіть його до 50 рядків і перевірте формат.';
    }
  };

  confirm.onchange = () => { apply.disabled = !confirm.checked || Boolean(application); };
  apply.onclick = async () => {
    const expected = context;
    if (!current(expected) || !confirm.checked || application) return;
    const scope = getScope();
    const allowedZones = new Set(zones(scope).map(zone => zone.id));
    const zoneId = rows[0]?.zone.value;
    if (!rows.length || rows.length > maxLines || !allowedZones.has(zoneId) || rows.some(row => row.zone.value !== zoneId)) {
      status.textContent = 'Для перенесення виберіть одну доступну зону для всіх рядків (до ' + maxLines + ').';
      return;
    }
    const values = rows.map(row => {
      const quantity = /^\d{1,9}(?:[.,]\d{1,2})?$/.test(row.amount.value.trim())
        ? Number(row.amount.value.trim().replace(',','.')) : null;
      return { description: row.description.value.trim(), quantity, unit: row.unit.value, catalogId: row.catalog.value || null };
    });
    if (values.some(value => !value.description || value.description.length > 150 || !(value.quantity > 0) ||
      !units.includes(value.unit) || value.catalogId &&
      !catalog(scope,zoneId,value.unit).some(item => item.id === value.catalogId))) {
      status.textContent = 'Виправте опис, обсяг, одиницю або прив’язку до каталогу.';
      return;
    }

    const request = {};
    application = request;
    clearAudio();
    const controls = [transcript,start,parse,confirm,apply,...rows.map(row => row.wrapper)];
    for (const control of controls) control.disabled = true;
    try {
      const result = await onApply({ actor: expected.actor,projectId: expected.projectId,zoneId,rows: values });
      if (!current(expected) || application !== request) return;
      if (result === false) throw new Error('Draft apply refused');
      emptyPreview();
      status.textContent = 'Рядки перенесено в чернетку. Звіт ще не надіслано.';
    } catch {
      if (current(expected) && application === request) status.textContent = 'Не вдалося перенести рядки. Перевірте чернетку.';
    } finally {
      if (application === request) {
        application = null;
        for (const control of controls) control.disabled = false;
        apply.disabled = !confirm.checked;
      }
    }
  };

  function stopAudio(ticket, message) {
    if (audio !== ticket) return;
    audio = null;
    start.disabled = false;
    stop.hidden = true;
    stop.disabled = false;
    if (current(ticket.scope) && message) status.textContent = message;
  }

  start.onclick = async () => {
    sync();
    if (!current(context) || audio || application) return;
    const ticket = { scope: context, recognizer: null };
    audio = ticket;
    start.disabled = true;
    stop.textContent = 'Скасувати перевірку диктування';
    stop.hidden = false;
    status.textContent = 'Перевіряємо підтримку локального диктування українською…';
    const available = () => audio === ticket && current(ticket.scope);
    const unavailable = 'Локальне диктування українською недоступне. Вставте або введіть текст.';
    try {
      const Recognition = globalThis.SpeechRecognition;
      if (typeof Recognition !== 'function' || typeof Recognition.available !== 'function') {
        stopAudio(ticket,unavailable);
        return;
      }
      const recognizer = new Recognition();
      if (!('processLocally' in recognizer)) { stopAudio(ticket,unavailable); return; }
      recognizer.lang = locale;
      recognizer.processLocally = true;
      if (recognizer.processLocally !== true ||
        await Recognition.available({ langs: [locale],processLocally: true }) !== 'available') {
        stopAudio(ticket,unavailable);
        return;
      }
      if (!available()) { stopAudio(ticket); return; }
      if (recognizer.processLocally !== true) { stopAudio(ticket,unavailable); return; }
      ticket.recognizer = recognizer;
      recognizer.interimResults = false;
      recognizer.continuous = true;
      recognizer.onresult = event => {
        if (!available()) return;
        const parts = [];
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index];
          if (result.isFinal && result[0]?.transcript?.trim()) parts.push(result[0].transcript.trim());
        }
        if (!parts.length) return;
        const combined = [transcript.value.trim(),...parts].filter(Boolean).join('\n');
        if (combined.length > 12000) {
          status.textContent = 'Текст перевищує допустимий обсяг. Зупиніть диктування й розберіть коротший фрагмент.';
          return;
        }
        transcript.value = combined;
        emptyPreview();
      };
      recognizer.onerror = () => {
        stopAudio(ticket,'Диктування перервано. Вставте або введіть текст.');
        try { recognizer.abort(); } catch {}
      };
      recognizer.onend = () => stopAudio(ticket,'Диктування завершено. Розберіть текст і перевірте рядки.');
      recognizer.start();
      if (!available()) return;
      stop.textContent = 'Зупинити диктування';
      status.textContent = 'Триває локальне диктування українською…';
    } catch {
      stopAudio(ticket,unavailable);
    }
  };
  stop.onclick = () => {
    if (!audio) return;
    if (!audio.recognizer) {
      stopAudio(audio,'Перевірку диктування скасовано. Вставте або введіть текст.');
      return;
    }
    stop.disabled = true;
    try { audio.recognizer.stop(); } catch { clearAudio(); }
  };

  // Text fields in a parent report form must not trigger that form's implicit submission.
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input,select')) event.preventDefault();
  });
  reset();
  return { sync, reset };
}
