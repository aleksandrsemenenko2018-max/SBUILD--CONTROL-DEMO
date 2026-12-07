import { readEstimateWorksheet } from './estimate-csv-import.js';
import { openEstimateZip } from './estimate-xlsx-zip.js';

const spreadsheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
const contentNs = 'http://schemas.openxmlformats.org/package/2006/content-types';
const supportsNumber = new Set([0, 1, 2, 3, 4, 37, 38, 39, 40, 49]);
const integer = /^(?:0|[1-9]\d*)$/u;
const element = (node, name) => Array.from(node.children).find(child => child.localName === name && child.namespaceURI === node.namespaceURI);
const children = (node, name) => Array.from(node.children).filter(child => child.localName === name && child.namespaceURI === node.namespaceURI);

function parseWorkbookXml(source, name, namespace) {
  if (!source || /<!DOCTYPE|<!ENTITY/iu.test(source)) throw new Error('Некоректний XML у XLSX.');
  const document = new DOMParser().parseFromString(source, 'application/xml');
  const root = document.documentElement;
  if (root.localName !== name || root.namespaceURI !== namespace || document.getElementsByTagName('parsererror').length) {
    throw new Error('Некоректний XML у XLSX.');
  }
  return root;
}

function relationshipPath(relationship, folder) {
  const mode = relationship.getAttribute('TargetMode');
  if (mode && mode !== 'Internal') throw new Error('Віддалені аркуші й таблиці XLSX недоступні.');
  const target = relationship.getAttribute('Target') || '';
  const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  if (!path.startsWith(folder) || !/^[\w-]+\.xml$/u.test(path.slice(folder.length))) {
    throw new Error('Непідтримуваний шлях до частини XLSX.');
  }
  return path;
}

function textRuns(node) {
  if (!node) return '';
  return Array.from(node.children)
    .filter(child => child.namespaceURI === node.namespaceURI && ['t', 'r'].includes(child.localName))
    .map(child => child.localName === 't' ? child.textContent : element(child, 't')?.textContent ?? '').join('');
}

function cellText(cell, strings, formats) {
  if (element(cell, 'f')) return '';
  const type = cell.getAttribute('t') || 'n';
  if (type === 'inlineStr') return textRuns(element(cell, 'is'));
  const raw = element(cell, 'v')?.textContent ?? '';
  if (type === 's') return integer.test(raw) ? strings[Number(raw)] ?? '' : '';
  if (type === 'str') return raw;
  const style = cell.getAttribute('s') ?? '0';
  return type === 'n' && integer.test(style) && supportsNumber.has(formats[Number(style)]) ? raw : '';
}

function worksheetRecords(sheet, strings, formats) {
  const data = element(sheet, 'sheetData');
  const rows = [];
  let last = 0;
  for (const row of data ? children(data, 'row') : []) {
    const ordinal = Number(row.getAttribute('r'));
    if (!Number.isSafeInteger(ordinal) || ordinal <= last || ordinal > 1048576) throw new Error('Некоректна нумерація рядків XLSX.');
    last = ordinal;
    const cells = [];
    for (const cell of children(row, 'c')) {
      const address = /^([A-Z]{1,2})([1-9]\d*)$/u.exec(cell.getAttribute('r') || '');
      if (!address || Number(address[2]) !== ordinal) throw new Error('Некоректна адреса комірки XLSX.');
      const index = Array.from(address[1]).reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
      if (index >= 32 || Object.hasOwn(cells, index)) throw new Error('Підтримуються до 32 стовпців XLSX без повторів.');
      const value = cellText(cell, strings, formats);
      if (value.length > 4000) throw new Error('Комірка XLSX задовга.');
      cells[index] = value;
    }
    if (cells.some(value => value.trim())) rows.push({ position: ordinal, cells: Array.from(cells, value => value ?? '') });
    if (rows.length > 1001) throw new Error('XLSX підтримує до 1000 позицій.');
  }
  return rows;
}

export async function readEstimateXlsx(bytes, parse = parseWorkbookXml) {
  const read = openEstimateZip(bytes);
  const content = parse(await read('[Content_Types].xml'), 'Types', contentNs);
  const workbookType = children(content, 'Override').find(item => item.getAttribute('PartName') === '/xl/workbook.xml');
  if (workbookType?.getAttribute('ContentType') !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml') {
    throw new Error('Оберіть звичайну книгу Excel XLSX.');
  }
  const workbook = parse(await read('xl/workbook.xml'), 'workbook', spreadsheetNs);
  const sheets = element(workbook, 'sheets');
  const list = sheets ? children(sheets, 'sheet') : [];
  if (list.length !== 1) throw new Error('Збережіть потрібний кошторис в окремій книзі XLSX з одним аркушем.');
  const links = parse(await read('xl/_rels/workbook.xml.rels'), 'Relationships', packageNs);
  const relationships = children(links, 'Relationship');
  const matched = relationships.filter(link => link.getAttribute('Id') === list[0].getAttributeNS(officeNs, 'id'));
  if (matched.length !== 1 || matched[0].getAttribute('Type') !== officeNs + '/worksheet') {
    throw new Error('У XLSX немає однозначного аркуша.');
  }
  const sheet = parse(await read(relationshipPath(matched[0], 'xl/worksheets/')), 'worksheet', spreadsheetNs);

  const related = async (type, root) => {
    const list = relationships.filter(link => link.getAttribute('Type') === officeNs + '/' + type);
    if (list.length > 1) throw new Error('Неоднозначна структура XLSX.');
    return list.length ? parse(await read(relationshipPath(list[0], 'xl/')), root, spreadsheetNs) : null;
  };
  const stringsRoot = await related('sharedStrings', 'sst');
  const styles = await related('styles', 'styleSheet');
  const formats = styles && element(styles, 'cellXfs');
  const numberFormats = formats ? children(formats, 'xf').map(format => {
    const id = format.getAttribute('numFmtId');
    return integer.test(id ?? '') ? Number(id) : -1;
  }) : [0];
  return readEstimateWorksheet(worksheetRecords(sheet, stringsRoot ? children(stringsRoot, 'si').map(textRuns) : [],
    numberFormats));
}
