const quantityFormat = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });

export function describeRequestProgress(request, movement) {
  const values = [request.quantity, movement?.received_quantity, movement?.issued_quantity];
  if (values.some(value => value == null || value === '')) return '';
  const [requested, received, issued] = values.map(Number);
  if ([requested, received, issued].some(value => !Number.isFinite(value) || value < 0)) return '';
  const difference = (left, right) => Math.round((left - right) * 1e6) / 1e6;
  const unit = request.unit;
  const amount = value => quantityFormat.format(value) + ' ' + unit;
  const outstanding = difference(requested, received);
  const unissued = difference(requested, issued);
  return [
    'Оприбутковано: ' + amount(received),
    'Видано: ' + amount(issued),
    outstanding > 0 ? 'До надходження: ' + amount(outstanding) :
      outstanding < 0 ? 'Понад заявку надійшло: ' + amount(-outstanding) : '',
    unissued < 0 ? 'Понад заявку видано: ' + amount(-unissued) : ''
  ].filter(Boolean).join(' · ');
}
