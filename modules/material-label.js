import { findMaterialByBarcode, materialReference } from './material-reference.js';

export function identifyMaterialLabel(source) {
  const text = String(source).normalize('NFKC').toUpperCase().replace(/[‐‑–—]/gu, '-');
  const codes = [...new Set(text.match(/(?<!\d)\d{13}(?!\d)/g) || [])];
  const catalog = new Map(materialReference.map(item => [item.id, item]));
  const matches = new Map();
  const packages = new Map();
  for (const code of codes) {
    const match = findMaterialByBarcode(code);
    if (!match) continue;
    const { id } = match.product;
    if (packages.has(id) && packages.get(id) !== match.packageSize) return { state: 'ambiguous' };
    packages.set(id, match.packageSize);
    matches.set(id, { id, text: code, packageSize: match.packageSize });
  }

  const lines = text.split(/\r?\n/u).map(line => line.replace(/\s+/gu, ' ').trim()).filter(Boolean);
  const patterns = [
    ['rotband-finish', /^(?:KNAUF )?ROTBAND FINISH$/u, 'KNAUF'],
    ['rotband', /^(?:KNAUF )?ROTBAND$/u, 'KNAUF'],
    ['ct17', /^(?:CERESIT )?(?:CT|СТ)[ -]?17$/u, 'CERESIT'],
    ['cl51', /^(?:CERESIT )?(?:CL|СL)[ -]?51 EXPRESS$/u, 'CERESIT'],
    ['cl152', /^(?:CERESIT )?(?:CL|СL)[ -]?152$/u, 'CERESIT']
  ];
  for (const [id, pattern, brand] of patterns) {
    for (const [index, line] of lines.entries()) {
      if (!pattern.test(line) || !(line.startsWith(brand + ' ') || lines[index - 1] === brand)) continue;
      // A separate adjacent variant word must not be silently ignored.
      if (/^(?:SUPER|PRO|FINISH|СУПЕР|КОНЦЕНТРАТ|CONCENTRATE|AERO)$/u.test(lines[index + 1] || '')) continue;
      if (!matches.has(id)) matches.set(id, { id, text: line });
    }
  }
  // A wrapped variant label is not sufficient for recognition, but it
  // can rule out treating a conflicting standard-package barcode as certain.
  const wrappedFinish = lines.some((line, index) => lines[index + 1] === 'FINISH' &&
    (line === 'KNAUF ROTBAND' || (line === 'ROTBAND' && lines[index - 1] === 'KNAUF')));
  if (wrappedFinish && matches.has('rotband')) return { state: 'ambiguous' };
  // An unsupported explicit PRO variant cannot confirm the standard Rotband
  // package, whether OCR puts its variant word on the same line or the next one.
  const explicitRotbandPro = lines.some((line, index) =>
    line === 'KNAUF ROTBAND PRO' ||
    (line === 'ROTBAND PRO' && lines[index - 1] === 'KNAUF') ||
    (lines[index + 1] === 'PRO' &&
      (line === 'KNAUF ROTBAND' || (line === 'ROTBAND' && lines[index - 1] === 'KNAUF'))));
  if (explicitRotbandPro && matches.has('rotband')) return { state: 'ambiguous' };
  if (matches.size !== 1) return { state: matches.size ? 'ambiguous' : 'unknown' };
  const [match] = matches.values();
  // Compare only explicitly labelled net mass in comparable kilograms.
  // Other weights, consumption instructions and non-mass package sizes
  // are not package-size evidence, and no unit conversion is inferred.
  const packageMass = /^(\d+(?:[.,]\d+)?)\s*(?:КГ|KG)$/u.exec((match.packageSize || '').toUpperCase());
  const massIdentity = value => value.replace(',', '.').replace(/^0+(?=\d)/u, '')
    .replace(/(\.[0-9]*?)0+$/u, '$1').replace(/\.$/u, '');
  if (packageMass && lines.some(line => {
    const netMass = /^(?:МАСА НЕТТО|МАССА НЕТТО|NET WEIGHT)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(?:КГ|KG)$/u.exec(line);
    return netMass && massIdentity(netMass[1]) !== massIdentity(packageMass[1]);
  })) return { state: 'ambiguous' };
  const product = catalog.get(match.id);
  return {
    state: 'matched', id: product.id, name: product.name, source: product.source,
    evidence: match.text, ...(match.packageSize ? { packageSize: match.packageSize } : {})
  };
}
