const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';
const officeRelations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const contentTypes = 'http://schemas.openxmlformats.org/package/2006/content-types';
const prolog = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function xml(value) {
  return String(value)
    .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/[&<>"']/gu, symbol => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
    })[symbol]);
}

const sumFormula = Symbol('spreadsheetSum');

export function spreadsheetSum(column, firstRow, lastRow, value) {
  if (!/^[A-Z]$/.test(column) || !Number.isInteger(firstRow) || !Number.isInteger(lastRow) ||
      firstRow < 1 || lastRow < firstRow || lastRow > 1048576 || !Number.isFinite(value)) {
    throw new Error('Некоректний діапазон підсумку Excel.');
  }
  return { [sumFormula]: `ROUND(SUM(${column}${firstRow}:${column}${lastRow}),2)`, value };
}

// Keep numeric cells numeric, but spell out the decimal so the estimate
// importer also accepts the exact quantities exported by this workbook.
export function plainCellNumber(value) {
  const raw = String(value);
  const [mantissa, exponent] = raw.split('e');
  if (exponent === undefined) return raw;
  const negative = mantissa.startsWith('-');
  const [whole, fraction = ''] = (negative ? mantissa.slice(1) : mantissa).split('.');
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  const magnitude = point <= 0 ? '0.' + '0'.repeat(-point) + digits
    : point >= digits.length ? digits + '0'.repeat(point - digits.length)
    : digits.slice(0, point) + '.' + digits.slice(point);
  return (negative ? '-' : '') + magnitude;
}

function worksheetXml(rows, columnWidths) {
  if (rows.length > 1048576 || rows.some(row => row.length > 16384)) {
    throw new Error('Рядки або стовпці перевищують ліміт Excel.');
  }
  let columns = '';
  if (columnWidths !== undefined) {
    if (!Array.isArray(columnWidths) || columnWidths.length > (rows[0]?.length ?? 0) ||
        Array.from(columnWidths).some(width => !Number.isInteger(width) || width < 1 || width > 255)) {
      throw new Error('Некоректна ширина стовпців Excel.');
    }
    if (columnWidths.length) columns = '<cols>' + columnWidths.map((width, column) =>
      '<col min="' + (column + 1) + '" max="' + (column + 1) + '" width="' + width + '" customWidth="1"/>').join('') + '</cols>';
  }
  const data = rows.map((row, index) => {
    const cells = row.map((value, col) => {
      let column = '';
      for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
        column = String.fromCharCode(65 + (n - 1) % 26) + column;
      }
      const position = ' r="' + column + (index + 1) + '"';
      if (typeof value === 'number' && Number.isFinite(value)) return '<c' + position + '><v>' + plainCellNumber(value) + '</v></c>';
      if (value?.[sumFormula]) return '<c' + position + '><f>' + value[sumFormula] + '</f><v>' + value.value + '</v></c>';
      if (value == null || value === '') return '<c' + position + '/>';
      return '<c' + position + ' t="inlineStr"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>';
    }).join('');
    return '<row r="' + (index + 1) + '">' + cells + '</row>';
  }).join('');
  return prolog + '<worksheet xmlns="' + spreadsheet + '">' + columns + '<sheetData>' + data + '</sheetData></worksheet>';
}

export function workbookParts(rows, additionalSheets = [], { columnWidths } = {}) {
  const sheets = [{ name: 'S-BUILD', rows }, ...additionalSheets];
  const names = new Set();
  const parts = sheets.map((sheet, position) => {
    const { name } = sheet;
    if (typeof name !== 'string' || !name.trim() || name.length > 31 ||
        /[\\/:?*\[\]]/.test(name) || name.startsWith("'") || name.endsWith("'") ||
        names.has(name.toUpperCase())) throw new Error('Некоректна назва аркуша Excel.');
    names.add(name.toUpperCase());
    return { name, index: position + 1, content: worksheetXml(sheet.rows, position === 0 ? columnWidths : undefined) };
  });
  const workbook = {
    '[Content_Types].xml': prolog + '<Types xmlns="' + contentTypes + '">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      parts.map(({ index }) => '<Override PartName="/xl/worksheets/sheet' + index +
        '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>',
    '_rels/.rels': prolog + '<Relationships xmlns="' + packageRelations + '">' +
      '<Relationship Id="rId1" Type="' + officeRelations + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': prolog + '<workbook xmlns="' + spreadsheet + '" xmlns:r="' + officeRelations + '">' +
      '<sheets>' + parts.map(({ index, name }) => '<sheet name="' + xml(name) + '" sheetId="' +
        index + '" r:id="rId' + index + '"/>').join('') + '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels': prolog + '<Relationships xmlns="' + packageRelations + '">' +
      parts.map(({ index }) => '<Relationship Id="rId' + index + '" Type="' + officeRelations +
        '/worksheet" Target="worksheets/sheet' + index + '.xml"/>').join('') + '</Relationships>',
  };
  for (const { index, content } of parts) workbook['xl/worksheets/sheet' + index + '.xml'] = content;
  return workbook;
}

export async function spreadsheetBlob(rows, additionalSheets = [], options) {
  const { zipSync } = await import('./vendor-fflate.js');
  const encoder = new TextEncoder();
  const files = Object.fromEntries(Object.entries(workbookParts(rows, additionalSheets, options)).map(([path, content]) => [path, encoder.encode(content)]));
  return new Blob([zipSync(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function downloadSpreadsheet(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
