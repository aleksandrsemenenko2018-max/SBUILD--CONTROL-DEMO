const formatQuantity = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 3 });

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
  const replacement = [material, unit, qty].some(input => input.value.trim())
    ? ' Матеріал, кількість та одиницю в поточній чернетці буде замінено.' : '';
  const amount = formatQuantity.format(draft.quantity) + ' ' + draft.unit;
  if (!window.confirm('Перенести в чернетку: ' + draft.material + ' · ' + amount + '?' + replacement)) return false;

  material.value = draft.material;
  unit.value = draft.unit;
  qty.value = String(draft.quantity);
  document.getElementById('matZone').value = '';
  document.querySelector('nav [data-tab="reports"]')?.click();
  document.getElementById('sbuildMaterials').open = true;
  document.getElementById('matRequestDraftStatus').textContent =
    'Чернетку заповнено. Уточніть матеріал, перевірте об’єкт, оберіть зону та вкажіть вид робіт перед надсиланням.';
  material.focus();
  return true;
}
