import { localizedUi } from './app-language.js';

const units = new Map([['mm', 'мм'], ['cm', 'см'], ['m', 'м']]);

export function mountWorkPhotoMeasurements({ sb, panel, getScope }) {
  const ui = localizedUi(panel.ownerDocument, 'workPhotoMeasurements');
  const form = panel.querySelector('form');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  const button = form.querySelector('button');
  let generation = 0;
  let pending = false;
  const attempts = new Map();
  let actor;

  function reset(clearAttempts = false) {
    generation++;
    pending = false;
    button.disabled = false;
    form.reset();
    list.replaceChildren();
    ui.clear(status);
    panel.hidden = true;
    if (clearAttempts) { attempts.clear(); actor = undefined; }
  }

  async function refresh() {
    const scope = getScope();
    if (actor !== scope?.actor) attempts.clear();
    actor = scope?.actor;
    reset();
    if (!scope?.photoId) return;
    const request = generation;
    const current = () => request === generation && getScope()?.photoId === scope.photoId && getScope()?.actor === scope.actor;
    try {
      const { data, error } = await sb.from('sbuild_work_photo_measurements').select('photo_id,label,value,unit')
        .eq('photo_id', scope.photoId).order('id');
      if (!current()) return;
      if (error || !Array.isArray(data)) throw error || new Error();
      for (const measurement of data) {
        if (measurement.photo_id !== scope.photoId || !units.has(measurement.unit)) continue;
        const item = panel.ownerDocument.createElement('li');
        item.textContent = measurement.label + ' · ' + measurement.value + ' ' + units.get(measurement.unit);
        list.append(item);
      }
      form.hidden = !scope.canMeasure;
      panel.hidden = false;
    } catch {
      if (current() && scope.canMeasure) {
        panel.hidden = false;
        form.hidden = true;
        ui.text(status, 'unavailable');
      }
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const scope = getScope();
    if (!scope?.canMeasure || !scope.photoId || pending) return;
    const label = form.elements.namedItem("label").value.trim();
    const value = form.elements.namedItem("value").value.trim().replace(',', '.');
    const quantity = Number(value);
    const unit = form.elements.namedItem("unit").value;
    if (!label || !/^\d{1,9}(?:\.\d{1,3})?$/.test(value) || !(quantity > 0 && quantity <= 100000000) ||
        !units.has(unit)) {
      ui.text(status, 'invalid');
      return;
    }
    const key = JSON.stringify([scope.actor, scope.photoId, label, quantity, unit]);
    let id = attempts.get(key);
    if (!id) {
      id = panel.ownerDocument.defaultView.crypto.randomUUID();
      attempts.set(key, id);
    }
    pending = true;
    button.disabled = true;
    const request = generation;
    const current = () => generation === request && getScope()?.actor === scope.actor && getScope()?.photoId === scope.photoId;
    try {
      const { data, error } = await sb.rpc('sbuild_record_work_photo_measurement', {
        p_id: id, p_photo_id: scope.photoId, p_label: label, p_value: quantity, p_unit: unit
      });
      if (error || data !== id) throw error || new Error();
      attempts.delete(key);
      if (current()) await refresh();
    } catch {
      if (current()) ui.text(status, 'unconfirmed');
    } finally {
      if (current()) { pending = false; button.disabled = false; }
    }
  };

  return { reset, refresh };
}
