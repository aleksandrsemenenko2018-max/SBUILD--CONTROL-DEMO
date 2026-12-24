import { getAppLanguage, mountAppLanguage } from './app-language.js';
import { prepareDictatedWork } from './dictated-work-preview.js';

import { reportUnits as units } from './report-draft.js';
const locale = 'uk-UA';
function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

export function mountDictatedWorkPreview({ panel, getScope, onApply, maxLines = 20 }) {
  const i18n = getAppLanguage(panel.ownerDocument) ?? mountAppLanguage({ document:panel.ownerDocument });
  const text = (node,key,params) => { i18n.setText(node,'dictatedWork.'+key,params); return node; };
  function options(select, values, placeholder, selected = select.value) {
    select.replaceChildren(text(new Option('',''),placeholder), ...values.map(({ id, label }) => new Option(label,id)));
    if (values.some(value => value.id === selected)) select.value = selected;
  }
  function field(row, label, control) {
    const wrapper = element('label');
    i18n.setLabel(control,'dictatedWork.'+label);
    wrapper.append(text(element('span'),label),control);
    row.append(wrapper);
    return control;
  }
  panel.innerHTML = `
    <h3 data-i18n="dictatedWork.heading"></h3>
    <label><span data-i18n="dictatedWork.input"></span><textarea data-transcript maxlength="12000"></textarea></label>
    <p data-i18n="dictatedWork.instructions"></p>
    <button type="button" data-start-local data-i18n="dictatedWork.start"></button>
    <button type="button" data-stop-local hidden data-i18n="dictatedWork.stop"></button>
    <button type="button" data-parse data-i18n="dictatedWork.parse"></button>
    <p data-dictated-status role="status"></p>
    <div data-dictated-lines></div>
    <div data-dictated-apply hidden>
      <label><input type="checkbox" data-confirm><span data-i18n="dictatedWork.confirm"></span></label>
      <button type="button" data-apply data-i18n="dictatedWork.apply"></button>
    </div>
  `;
  i18n.render();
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
  const fold = panel.closest?.('details');
  const expanded = () => !fold || fold.open;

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
    parse.disabled = confirm.disabled = Boolean(application);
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
    i18n.setPlainText(status, '');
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
      'noCatalog', selected);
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
        options(row.zone,zones(scope),'chooseZone');
        updateRowChoices(row,scope);
      }
      invalidateConfirmation();
    }
    panel.hidden = false;
  }

  function rowFrom(line, scope) {
    const wrapper = element('fieldset');
    wrapper.append(text(element('legend'),'item',{count:line.line}),element('p',line.source));
    if (line.issues.length) {
      const hints = element('p');
      for (const [index, issue] of line.issues.entries()) {
        if (index) hints.append(' ');
        hints.append(text(element('span'),issue));
      }
      wrapper.append(hints);
    }
    const zone = field(wrapper,'zone',element('select'));
    const description = field(wrapper,'description',element('input'));
    const amount = field(wrapper,'quantity',element('input'));
    const unit = field(wrapper,'unit',element('select'));
    const catalogSelect = field(wrapper,'catalog',element('select'));
    amount.inputMode = 'decimal';
    description.maxLength = 150;
    description.value = line.workText;
    amount.value = line.quantity === null ? line.quantityText : String(line.quantity);
    options(zone,zones(scope),'chooseZone',line.zoneId);
    options(unit,units.map(value => ({ id: value,label: value })),'chooseUnit',line.unit);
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

  transcript.oninput = () => { clearAudio(); emptyPreview(); i18n.setPlainText(status, ''); };
  parse.onclick = () => {
    sync();
    if (!expanded() || !current(context) || audio || application) return;
    emptyPreview();
    try {
      const scope = getScope();
      const preview = prepareDictatedWork(transcript.value,scope);
      rows = preview.lines.map(line => rowFrom(line,scope));
      target.replaceChildren(...rows.map(row => row.wrapper));
      actions.hidden = rows.length === 0;
      text(status, rows.length ? 'review' : 'empty');
    } catch {
      text(status,'parseFailed');
    }
  };

  confirm.onchange = () => { apply.disabled = !confirm.checked || Boolean(audio || application); };
  apply.onclick = async () => {
    const expected = context;
    if (!current(expected) || !confirm.checked || audio || application) return;
    const scope = getScope();
    const allowedZones = new Set(zones(scope).map(zone => zone.id));
    const zoneId = rows[0]?.zone.value;
    if (!rows.length || rows.length > maxLines || !allowedZones.has(zoneId) || rows.some(row => row.zone.value !== zoneId)) {
      text(status,'singleZone',{count:maxLines});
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
      text(status,'invalid');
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
      text(status,'applied');
    } catch {
      if (current(expected) && application === request) text(status,'applyFailed');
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
    parse.disabled = confirm.disabled = Boolean(application);
    stop.hidden = true;
    stop.disabled = false;
    invalidateConfirmation();
    if (current(ticket.scope) && message) text(status,message);
  }

  function interruptAudio(ticket) {
    stopAudio(ticket,'interrupted');
    try { ticket.recognizer?.abort(); } catch {}
  }

  start.onclick = async () => {
    sync();
    if (!current(context) || audio || application) return;
    const ticket = { scope: context, recognizer: null };
    audio = ticket;
    start.disabled = true;
    parse.disabled = confirm.disabled = apply.disabled = true;
    text(stop,'cancelProbe');
    stop.hidden = false;
    text(status,'checking');
    const available = () => audio === ticket && expanded() && current(ticket.scope);
    const unavailable = 'unavailable';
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
          text(status,'tooLong');
          return;
        }
        transcript.value = combined;
        emptyPreview();
      };
      recognizer.onerror = () => interruptAudio(ticket);
      recognizer.onend = () => stopAudio(ticket,'ended');
      recognizer.start();
      if (!available()) return;
      text(stop,'stop');
      text(status,'recording');
    } catch {
      stopAudio(ticket,unavailable);
    }
  };
  fold?.addEventListener('toggle', () => {
    const ticket = audio;
    if (expanded() || !ticket) return;
    if (ticket.recognizer) interruptAudio(ticket);
    else stopAudio(ticket,'probeCancelled');
  });
  stop.onclick = () => {
    if (!audio) return;
    if (!audio.recognizer) {
      stopAudio(audio,'probeCancelled');
      return;
    }
    const ticket = audio;
    stop.disabled = true;
    try { ticket.recognizer.stop(); } catch { interruptAudio(ticket); }
  };

  // Text fields in a parent report form must not trigger that form's implicit submission.
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input,select')) event.preventDefault();
  });
  reset();
  return { sync, reset };
}
