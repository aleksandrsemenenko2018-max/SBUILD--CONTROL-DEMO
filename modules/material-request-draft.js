import { getAppLanguage, localizedUi, translateAppText } from './app-language.js';

const locale = { uk: 'uk-UA', ru: 'ru-RU', en: 'en-US' };

export function roundUpQuantity(quantity) {
  const nearest = Math.round(quantity);
  const tolerance = Number.EPSILON * Math.max(1, quantity) * 2;
  return nearest > 0 && Math.abs(quantity - nearest) <= tolerance ? nearest : Math.ceil(quantity);
}

export function procurementQuantity(quantity) {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  const thousandths = roundUpQuantity(quantity * 1000);
  return Number.isSafeInteger(thousandths) && thousandths > 0 ? thousandths / 1000 : null;
}

export function estimateMaterialDraft(row) {
  if (row?.kind !== 'material' || row.approved !== true || typeof row.label !== 'string' ||
      typeof row.unit !== 'string' || !['number', 'string'].includes(typeof row.quantity)) return null;
  const material = row.label.trim();
  const unit = row.unit.trim();
  const quantity = procurementQuantity(Number(row.quantity));
  return material && unit && quantity !== null ? { material, unit, quantity } : null;
}

export function stageMaterialRequestDraft(draft) {
  const request = document.getElementById('matRequestForm');
  const { material, unit, qty } = request.elements;
  const language = getAppLanguage(document)?.language ?? 'uk';
  const translate = (key, params) => translateAppText(language, 'materialDraftCopy.' + key, params);
  const message = [material, unit, qty].some(input => input.value.trim()) ? translate('overwrite') : '';
  const quantity = new Intl.NumberFormat(locale[language], { maximumFractionDigits: 3 }).format(draft.quantity);
  if (!window.confirm(translate('confirm', { name: draft.material, quantity, unit: draft.unit, message }))) return false;

  material.value = draft.material;
  unit.value = draft.unit;
  qty.value = String(draft.quantity);
  document.getElementById('matZone').value = '';
  document.querySelector('nav [data-tab="reports"]')?.click();
  document.getElementById('sbuildMaterials').open = true;
  localizedUi(document, 'materialDraftCopy').text(document.getElementById('matRequestDraftStatus'), 'ready');
  material.focus();
  return true;
}
