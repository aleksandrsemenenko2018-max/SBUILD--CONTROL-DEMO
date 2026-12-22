import { mountEstimateGenerator } from './estimate-generator-ui.js';
import {matchesPage,reviewedInputs,validMeasurement} from './estimate-measurement.js';
import { getAppLanguage, localizedUi, translateAppText } from './app-language.js';
import { mountEstimateImportPanel } from './estimate-import-panel.js';
import { buildReviewedEstimate, describeEstimateCandidateSource, describeEstimateReference, estimateCandidates, estimateCsv, estimateMaterialRequirement, estimateRows, positionedRows } from './pdf-estimate.js';
import { buildEstimatePresentation, renderEstimatePresentation } from './estimate-presentation.js';
import { downloadSpreadsheet, spreadsheetBlob } from './spreadsheet.js';
import { maxEstimateCsvBytes, readEstimateCsv } from './estimate-csv-import.js';
import { readEstimateXlsx } from './estimate-xlsx-import.js';
import { estimateMaterialDraft, stageMaterialRequestDraft } from './material-request-draft.js';

import { mountPdfMeasure } from './pdf-measure.js';
import { loadPdfJs } from './local-pdfjs.js';
const pdfInput = document.getElementById('pdf');
const analyse = document.getElementById('analysePdf');
const csvInput = document.getElementById('estimateCsvFile');
const csvImport = document.getElementById('readEstimateCsv');
const output = document.getElementById('pdfEstimateRows');
const status = document.getElementById('pdfEstimateStatus');
for (const control of [csvInput,csvImport]) control.setAttribute('aria-describedby',status.id);
function setImportBusy(busy) {
  csvImport.setAttribute('aria-disabled',String(busy));
}
function focusImportFileForCorrection() {
  if (document.activeElement===csvImport) csvInput.focus();
}
const statusUi = () => localizedUi(status.ownerDocument,'estimateAnalysis');
function showUnappliedPdfStatus(key) {
  if (!rows.length) statusUi().text(status,key);
  else statusUi().text(status,'pdfPreviousRows', translate => ({message:translate('estimateAnalysis.'+key)}));
}
const readError = (key, issueRows) => Object.assign(new Error(key), { estimateAnalysisKey:key, issueRows });
const readErrorKeys = new Set(['pdfFormat','pdfPageLimit','pdfItemLimit']);
const importReadErrorKeys = new Set(['importCsvColumns','importXlsxColumns','importNoUsableRows']);
function showEstimateImportError(error) {
  if (error?.estimateAnalysisKey==='importNoUsableRows'&&error.issueRows?.length) {
    statusUi().text(status,'importNoUsableRowsWithIssues',{
      count:error.issueRows.length,message:error.issueRows.slice(0, 12).join(', '),
    });
  } else if (importReadErrorKeys.has(error?.estimateAnalysisKey)) statusUi().text(status,error.estimateAnalysisKey);
  else statusUi().plain(status,error.message);
}
const references = document.getElementById('pdfEstimateReferences');
const rows = [];
const materialForm = document.getElementById('pdfEstimateMaterialForm');
const materialWork = materialForm.elements.work;
const procurement = document.getElementById('pdfEstimateProcurement');
const openProcurement = document.getElementById('pdfEstimateProcurementDraft');
let selection = 0;
let csvVersion = 0;
let sourceReferences = [];
let storedPdf = null;
let activePdfRead = null;

function field(type, value, label, update) {
  const input = document.createElement('input');
  input.type = type;
  input.setAttribute('aria-label', label);
  if (type === 'checkbox') input.checked = value;
  else input.value = value;
  if (type === 'number') {
    input.min = '0';
    input.step = 'any';
    input.inputMode = 'decimal';
  }
  input.addEventListener('input', () => update(type === 'checkbox' ? input.checked : input.value));
  return input;
}

function updateEstimateChoices() {
  const prior = materialWork.value;
  const priorProcurement = procurement.value;
  procurement.replaceChildren(new Option('Оберіть погоджений матеріал', ''));
  materialWork.replaceChildren(new Option('Оберіть погоджену роботу', ''));
  for (const [index, row] of rows.entries()) {
    if (row.approved && row.kind === 'work') {
      materialWork.append(new Option(row.label + ' · ' + row.quantity + ' ' + row.unit, String(index)));
    }
    const draft = estimateMaterialDraft(row);
    if (draft) procurement.add(new Option(draft.material + ' · ' + draft.quantity + ' ' + draft.unit, String(index)));
  }
  if (Array.from(materialWork.options).some(option => option.value === prior)) materialWork.value = prior;
  if (Array.from(procurement.options).some(option => option.value === priorProcurement)) procurement.value = priorProcurement;
  openProcurement.disabled = procurement.value === '';
}

procurement.addEventListener('change', () => { openProcurement.disabled = procurement.value === ''; });
openProcurement.addEventListener('click', () => {
  if (procurement.value === '') return;
  const draft = estimateMaterialDraft(rows[Number(procurement.value)]);
  if (draft) stageMaterialRequestDraft(draft);
});

materialForm.addEventListener('submit', event => {
  event.preventDefault();
  try {
    const { work, ...data } = Object.fromEntries(new FormData(materialForm));
    rows.push(estimateMaterialRequirement(work === '' ? null : rows[Number(work)], data));
    drawRows();
    statusUi().text(status,'materialAdded');
  } catch (error) {
    statusUi().plain(status,error.message);
  }
});

const restoredRows = new WeakSet();
let drawingView = null;
export function detachDrawingMeasure() {
  drawingView = null;
}

export function attachDrawingMeasure({file,frame,page,viewport,pdfSha256,isScan,registered}) {
  const matches = m => frame.isConnected && matchesPage(m,pdfSha256,page,viewport) &&
    (!m.document || (registered?.pdfId===m.document.pdfId && registered.projectId===m.document.projectId &&
      registered.roomId===m.document.roomId));
  const measurements = () => rows.filter(row=>row.measurement && matches(row.measurement));
  const notice = document.createElement('p');
  notice.setAttribute('role','status');
  frame.before(notice);
  if (!pdfSha256) {
    notice.textContent = 'Для звірки PDF потрібне захищене з’єднання та підтримка SHA-256.';
    return;
  }
  const refresh = mountPdfMeasure({file,frame,page,viewport,isScan,
    marks:()=>measurements().filter(row=>validMeasurement(row.measurement,row)).map(row=>row.measurement),
    nextId:()=>{
      const used = new Set(rows.filter(row=>row.measurement?.pdfSha256===pdfSha256 && row.measurement.page===page).map(row=>row.measurement.id));
      let i=1;
      while (used.has('M'+page+'.'+i)) i++;
      return 'M'+page+'.'+i;
    },
    append(data,mark) {
      const row = {...data,kind:'work',approved:false,workerRate:'',customerRate:'',measurementVerified:true};
      if (registered?.roomId && registered.roomName) {
        row.roomLabel = registered.roomName;
        row.roomSource = 'PDF '+registered.pdfId+' · '+registered.roomId;
      }
      row.measurement = {schema:1,pdfSha256,page,id:mark.id,points:mark.points,scale:mark.scale,
        ...(mark.rings && {rings:mark.rings}),
        ...(registered && {document:{projectId:registered.projectId,pdfId:registered.pdfId,roomId:registered.roomId}}),
        unit:data.unit,depthMetres:mark.depthMetres,verified:true,review:reviewedInputs(row)};
      rows.push(row);
      drawRows();
    },
  });
  const attach = document.createElement('button');
  attach.type='button';
  attach.textContent='Прив’язати локальні виміри цієї сторінки до PDF проєкту';
  const localRows=()=>measurements().filter(row=>!row.measurement.document);
  attach.onclick=()=>{
    if (!registered || drawingView?.matches!==matches) return;
    for(const row of localRows()){
      row.measurement={...row.measurement,document:{pdfId:registered.pdfId,
        projectId:registered.projectId,roomId:registered.roomId}};
      if(registered.roomId && registered.roomName){
        row.roomLabel=registered.roomName;
        row.roomSource='PDF '+registered.pdfId+' · '+registered.roomId;
      }
    }
    drawRows();
  };
  notice.after(attach);
  drawingView = {matches,refresh(){
    attach.hidden=!registered || !localRows().length;
    const mismatch = rows.some(row=>row.measurement?.page===page && !matches(row.measurement));
    notice.textContent = mismatch ? 'Інший PDF або сторінка. Невідповідні позначки приховано.' : '';
    refresh();
  }};
  drawingView.refresh();
}

function drawRows() {
  output.replaceChildren();
  for (const [index, row] of rows.entries()) {
    const item = document.createElement('tr');
    function invalidateMeasurement() {
      if (!row.measurement) return;
      row.measurement = {...row.measurement,verified:false};
      row.measurementVerified = false;
      item.querySelector('[data-verified-measure]').checked = false;
      approval.disabled = true;
      drawingView?.refresh();
    }
    const addField = (key, label, type) => {
      const cell = item.insertCell();
      const control = field(type, row[key], label + ' · ' + (index + 1), value => {
        row[key] = value;
        if (['label','quantity','unit'].includes(key)) invalidateMeasurement();
        if (['label', 'quantity', 'unit'].includes(key) && row.approved) {
          row.approved = false;
          item.querySelector('input[type="checkbox"]').checked = false;
        }
        if (['approved', 'label', 'quantity', 'unit'].includes(key)) updateEstimateChoices();
      });
      getAppLanguage(document)?.setLabel(control, 'estimateEditor.' + key, { count:index + 1 });
      cell.append(control);
    };
    for (const [key, label, type] of [
      ['approved', 'Погодити позицію', 'checkbox'], ['label', 'Назва', 'text'],
      ['quantity', 'Обсяг', 'number'], ['unit', 'Одиниця', 'text'],
      ['workerRate', 'Розцінка виконавця', 'number'], ['customerRate', 'Розцінка замовника', 'number']
    ]) addField(key, label, type);
    const approval = item.querySelector('input[type="checkbox"]');
    const kind = document.createElement('select');
    kind.setAttribute('aria-label', 'Тип · ' + (index + 1));
    const language = getAppLanguage(document);
    language?.setLabel(kind, 'estimateEditor.kind', { count:index + 1 });
    for (const [name,value,key] of [['Оберіть тип','','chooseKind'],['Робота','work','work'],['Матеріал','material','material']]) {
      const option = new Option(name,value);
      language?.setText(option, 'estimateEditor.'+key);
      kind.add(option);
    }
    kind.value = row.kind;
    approval.disabled = !kind.value || row.measurementVerified === false;
    kind.onchange = () => {
      row.kind = kind.value;
      invalidateMeasurement();
      row.approved = false;
      approval.checked = false;
      approval.disabled = !kind.value || row.measurementVerified === false;
      updateEstimateChoices();
    };
    item.insertCell().append(kind);
    const evidence = item.insertCell();
    evidence.textContent = describeEstimateCandidateSource(row);
    if (row.measurement) {
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.dataset.verifiedMeasure = '';
      check.checked = row.measurementVerified;
      check.onchange = () => {
        if (check.checked && !drawingView?.matches(row.measurement)) {
          statusUi().plain(status,'Відкрийте оригінальний PDF на сторінці '+row.page+' для звірки.');
          check.checked = false;
        }
        const reviewed = {...row.measurement,verified:true,review:reviewedInputs(row)};
        row.measurementVerified = check.checked && !!row.label.trim() && validMeasurement(reviewed,row);
        row.measurement = row.measurementVerified ? reviewed : {...row.measurement,verified:false};
        if (check.checked && !row.measurementVerified)
          statusUi().plain(status,'Перевірте назву, обсяг і вихідну одиницю виміру '+row.measurement.unit+'.');
        drawingView?.refresh();
        check.checked = row.measurementVerified;
        approval.disabled = !kind.value || !check.checked;
        if (!check.checked) {
          row.approved = approval.checked = false;
          updateEstimateChoices();
        }
      };
      label.append(check,' Вимір перевірено');
      evidence.append(label);
    }
    const room = item.insertCell();
    room.textContent = row.roomLabel || '—';
    if (row.roomSource) room.title = row.roomSource;
    output.append(item);
  }
  drawingView?.refresh();
  updateEstimateChoices();
}

export function resetPdfEstimate() {
  csvVersion++;
  csvInput.value = '';
  setImportBusy(false);
  pdfInput.value = '';
  rows.length = 0;
  materialForm.reset();
  drawRows();
  pdfInput.dispatchEvent(new Event('change'));
}

export function getSelectedPdf() {
  return storedPdf ?? pdfInput.files[0];
}

export function setStoredPdf(file,projectId) {
  const selected = document.querySelector('#estimateImportPanel [data-estimate-project]')?.value;
  if (projectId && (selected===projectId || (!selected && rows.some(row=>row.measurement)))) {
    pdfInput.value = '';
    pdfInput.dispatchEvent(new Event('change'));
  } else resetPdfEstimate();
  storedPdf = file;
}

pdfInput.addEventListener('change', () => {
  storedPdf = null;
  selection++;
  const previous = activePdfRead;
  activePdfRead = null;
  if (previous) void disposePdfRead(previous);
  analyse.disabled = false;
  sourceReferences = [];
  references.replaceChildren();
  if (rows.length && pdfInput.files[0]) showUnappliedPdfStatus('pdfSelected');
  else statusUi().clear(status);
});

csvInput.addEventListener('change', () => {
  csvVersion++;
  setImportBusy(false);
});

csvImport.addEventListener('click', async () => {
  if (csvImport.getAttribute('aria-disabled')==='true') return;
  const file = csvInput.files[0];
  if (!file || file.size > maxEstimateCsvBytes) {
    statusUi().text(status,'importSize');
    focusImportFileForCorrection();
    return;
  }
  const current = ++csvVersion;
  const priorSelection = selection;
  setImportBusy(true);
  try {
    const bytes = await file.arrayBuffer();
    if (current !== csvVersion || priorSelection !== selection) return;
    let imported;
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      imported = await readEstimateXlsx(new Uint8Array(bytes));
    } else if (file.name.toLowerCase().endsWith('.csv')) {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { throw new Error('Збережіть CSV у кодуванні UTF-8.'); }
      imported = readEstimateCsv(text);
    } else throw new Error('Підтримуються файли CSV та XLSX.');
    if (current !== csvVersion || priorSelection !== selection) return;
    if (!imported.rows.length) throw readError('importNoUsableRows', imported.issues);
    if (rows.length && !window.confirm('Замінити відкритий кошторис імпортованими рядками?')) return;

    resetPdfEstimate();
    rows.push(...imported.rows);
    drawRows();
    statusUi().text(status,'imported',translate=>({
      count:imported.rows.length,
      skipped:imported.issues.length ? ' '+translate('estimateAnalysis.importSkipped',{
        count:imported.issues.length,message:imported.issues.slice(0, 12).join(', '),
      }) : '',
    }));
  } catch (error) {
    if (current === csvVersion && priorSelection === selection) {
      showEstimateImportError(error);
      focusImportFileForCorrection();
    }
  } finally {
    if (current === csvVersion) setImportBusy(false);
  }
});

function disposePdfRead(read) {
  if (!read.loading) return Promise.resolve();
  if (!read.disposal) read.disposal = Promise.resolve().then(() => read.loading.destroy()).catch(() => {});
  return read.disposal;
}

analyse.addEventListener('click', async () => {
  const file = getSelectedPdf();
  if (!file || file.size > 20 * 1024 * 1024) {
    showUnappliedPdfStatus('pdfSize');
    return;
  }
  const current = ++selection;
  analyse.disabled = true;
  pdfInput.dispatchEvent(new Event('sbuild:pdf-reading'));
  showUnappliedPdfStatus('readingPdf');
  const read = {loading:null,disposal:null};
  activePdfRead = read;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (current !== selection) return;
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw readError('pdfFormat');
    // Bind the proposal to the exact array transferred to PDF.js. The digest stays local.
    const digest = await globalThis.crypto?.subtle?.digest('SHA-256',bytes);
    const pdfHash = digest && Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
    if (current !== selection) return;
    const pdfjs = await loadPdfJs();
    if (current !== selection) return;
    read.loading = pdfjs.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
    const document = await read.loading.promise;
    if (current !== selection) return;
    if (document.numPages > 60) throw readError('pdfPageLimit');
    const pages = [];
    let extractedItems = 0;
    for (let page = 1; page <= document.numPages && current === selection; page++) {
      const content = await (await document.getPage(page)).getTextContent();
      extractedItems += content.items.length;
      if (extractedItems > 60000) throw readError('pdfItemLimit');
      pages.push({ page, rows: positionedRows(content.items) });
    }
    if (current !== selection) return;
    const result = estimateCandidates(pages);
    const noItems = pages.some(page => page.rows.length) ? 'pdfNoQuantities' : 'pdfNoText';
    if (rows.length) {
      if (!result.candidates.length) {
        references.textContent = result.references.map(describeEstimateReference).join('\n');
        showUnappliedPdfStatus(noItems);
        return;
      }
      const language = getAppLanguage(status.ownerDocument)?.language ?? 'uk';
      if (!window.confirm(translateAppText(language,'estimateAnalysis.replacePdf'))) {
        showUnappliedPdfStatus('pdfDraftKept');
        return;
      }
    }
    materialForm.reset();
    rows.splice(0, rows.length, ...result.candidates.map(row => ({ ...row, approved: false, workerRate: '', customerRate: '' })));
    drawRows();
    sourceReferences = result.references;
    pdfInput.dispatchEvent(new CustomEvent('sbuild:pdf-read',{detail:{pdfHash}}));
    references.textContent = result.references.map(describeEstimateReference).join('\n');
    const pagesWithoutText = pages.filter(page => !page.rows.length).map(page => page.page);
    const notice = rows.length ? (pagesWithoutText.length ? 'pdfFoundPartial' : 'pdfFound') : noItems;
    statusUi().text(status, notice, {count:rows.length,message:pagesWithoutText.join(', ')});
  } catch (error) {
    if (current === selection) showUnappliedPdfStatus(readErrorKeys.has(error?.estimateAnalysisKey) ? error.estimateAnalysisKey : 'pdfFailed');
  } finally {
    await disposePdfRead(read);
    if (activePdfRead === read) {
      activePdfRead = null;
      analyse.disabled = false;
    }
  }
});

document.getElementById('addPdfEstimateRow').addEventListener('click', () => {
  rows.push({ label: '', unit: '', quantity: '', page: null, approved: false, kind: 'work', workerRate: '', customerRate: '' });
  drawRows();
});

for (const [id, audience] of [['exportPdfWorkerEstimate', 'worker'], ['exportPdfCustomerEstimate', 'customer']]) {
  document.getElementById(id).addEventListener('click', () => {
    try {
      const estimate = buildReviewedEstimate(rows, audience);
      if (!estimate.length) throw new Error('Позначте погоджені позиції.');
      const url = URL.createObjectURL(new Blob([estimateCsv(estimate)], { type: 'text/csv;charset=utf-8' }));
      const download = document.createElement('a');
      download.href = url;
      download.download = 'sbuild-estimate-' + audience + '.csv';
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      statusUi().text(status,'exported',{count:estimate.length});
    } catch (error) {
      statusUi().plain(status,error.message);
    }
  });
}

function estimateWorkbookWidths(header) {
  const widths = new Map([
    ['Позиція',48], ['Одиниця',12], ['Обсяг',12], ['Розцінка',14], ['Сума',14],
    ['Сторінка',12], ['Підстава обсягу',38], ['Тип',14], ['Приміщення з PDF',26],
  ]);
  return header.map(name=>widths.get(name)??14);
}
for (const [id, audience] of [['exportPdfWorkerXlsx', 'worker'], ['exportPdfCustomerXlsx', 'customer']]) {
  const button = document.getElementById(id);
  let exporting = false;
  button.addEventListener('click', async () => {
    if (exporting || button.disabled) return;
    exporting = true;
    const selected = selection;
    const preserveFocus = document.activeElement === button;
    if (preserveFocus) button.setAttribute('aria-disabled','true');
    else button.disabled = true;
    try {
      const estimate = buildReviewedEstimate(rows, audience);
      if (!estimate.length) throw new Error('Позначте погоджені позиції.');
      const workbookRows = estimateRows(estimate);
      const file = await spreadsheetBlob(workbookRows, [], { columnWidths: estimateWorkbookWidths(workbookRows[0]) });
      if (selected !== selection) return;
      downloadSpreadsheet(file, 'sbuild-estimate-' + audience);
      statusUi().text(status,'exported',{count:estimate.length});
    } catch (error) {
      if (selected === selection) statusUi().plain(status,error.message);
    } finally {
      exporting = false;
      if (preserveFocus) button.removeAttribute('aria-disabled');
      else button.disabled = false;
    }
  });
}

for (const [id, audience] of [['printPdfWorkerEstimate', 'worker'], ['printPdfCustomerEstimate', 'customer']]) {
  document.getElementById(id).addEventListener('click', () => {
    try {
      const estimate = buildReviewedEstimate(rows, audience);
      if (!estimate.length) throw new Error('Позначте погоджені позиції.');
      const locale = audience === 'customer' ? getAppLanguage(output.ownerDocument)?.language ?? 'uk' : 'uk';
      const presentation = audience === 'customer' ? buildEstimatePresentation(estimate, locale) : null;
      const preview = window.open('', '_blank');
      if (!preview) throw new Error('Дозвольте відкрити вікно попереднього перегляду.');
      preview.opener = null;
      const doc = preview.document;
      doc.documentElement.lang = locale;
      doc.title = audience === 'worker' ? 'Кошторис виконавця' : 'Кошторис замовника';
      const style = doc.createElement('style');
      style.textContent = 'body{font:14px system-ui;padding:1rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #777;padding:.4rem;text-align:left}tr{break-inside:avoid}@media print{button{display:none}}';
      if (audience === 'customer') style.textContent += 'h2{break-after:avoid}td{overflow-wrap:anywhere}th{white-space:normal;overflow-wrap:normal;word-break:normal}@media print{thead{display:table-header-group;break-inside:avoid;page-break-inside:avoid}th{font-size:12px;padding:.25rem}table:has(tbody[data-estimate-print-section-tail]),table[data-estimate-print-evidence]{table-layout:fixed}table:has(tbody[data-estimate-print-section-tail]) th:nth-child(1){width:6%}table:has(tbody[data-estimate-print-section-tail]) th:nth-child(2){width:43%}table:has(tbody[data-estimate-print-section-tail]) th:nth-child(4){width:12%}table[data-estimate-print-evidence] th:first-child{width:27%}table[data-estimate-print-evidence] th:nth-child(6){width:10%}table[data-estimate-print-evidence] th:nth-child(7){width:17%}tbody[data-estimate-print-section-tail]{break-inside:avoid;page-break-inside:avoid}}';
      // A mobile popup defaults to a scaled 980px layout. Let the tables
      // scroll locally on screen while preserving the original print layout.
      const viewport = doc.createElement('meta');
      viewport.name = 'viewport';
      viewport.content = 'width=device-width, initial-scale=1';
      style.textContent += `@media screen and (max-width:760px){
        body{padding:.5rem;overflow-wrap:anywhere}
        button{font:inherit;min-height:44px;max-width:100%}
        table{display:block;max-width:100%;overflow-x:auto;overscroll-behavior-x:contain}
        td,th{min-width:4em;overflow-wrap:normal}
        td:nth-child(2),table[data-estimate-print-evidence] td:first-child{min-width:9em;overflow-wrap:anywhere}
      }`;
      doc.head.append(viewport,style);
      const title = doc.createElement('h1');
      title.textContent = doc.title;
      const print = doc.createElement('button');
      print.textContent = 'Друкувати / зберегти PDF';
      print.onclick = () => preview.print();
      const table = doc.createElement('table');
      const customerHead = presentation ? table.createTHead() : null;
      const customerBody = presentation ? table.createTBody() : null;
      for (const [rowIndex, values] of estimateRows(estimate).entries()) {
        const row = (rowIndex ? customerBody ?? table : customerHead ?? table).insertRow();
        for (const value of values) {
          const cell = doc.createElement(rowIndex ? 'td' : 'th');
          if (customerHead && !rowIndex) cell.scope = 'col';
          cell.textContent = value ?? '';
          row.append(cell);
        }
      }
      doc.body.append(title, print);
      if (audience === 'customer') {
        const evidence = doc.createElement('h2');
        evidence.textContent = presentation.evidence;
        table.setAttribute('data-estimate-print-evidence','');
        doc.body.append(renderEstimatePresentation(doc,presentation),evidence);
      }
      doc.body.append(table);
    } catch (error) {
      statusUi().plain(status,error.message);
    }
  });
}

export function mountPlanClassification(invoke) {
  const panel = document.getElementById('pdfClassification');
  const form = panel.querySelector('form');
  const lineList = panel.querySelector('[data-classification-lines]');
  const result = panel.querySelector('[role="status"]');
  const ui = () => localizedUi(panel.ownerDocument, 'estimateClassifier');
  const project = form.elements.project;
  const submit = form.querySelector('button');
  let version = 0;
  let generator;

  function clear() {
    generator?.clear();
    version++;
    lineList.replaceChildren();
    ui().clear(result);
    form.elements.consent.checked = false;
    submit.disabled = true;
  }

  function fillLines(event) {
    clear();
    const seen = new Set();
    const sources = [...rows.filter(row => row.page && !row.measurement).map(row => ({ page: row.page, source: row.source })), ...sourceReferences];
    let total = 0;
    for (const { page, source } of sources) {
      const key = page + ':' + source;
      if (seen.has(key) || !source || source.length > 300 || total + source.length > 12000) continue;
      if (seen.size >= 120) break;
      seen.add(key);
      total += source.length;
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.dataset.page = page;
      box.value = source;
      const label = document.createElement('label');
      const caption = document.createElement('span');
      ui().text(caption,'source',{page,message:source});
      label.append(box,caption);
      lineList.append(label);
    }
    submit.disabled = !seen.size;
    if (seen.size && event?.detail?.pdfHash) {
      generator ??= mountEstimateGenerator({panel,form,lineList,project,invoke,getRows:()=>rows,
        getReferences:()=>sourceReferences,getFile:getSelectedPdf,drawRows});
      generator.prepare(event.detail.pdfHash);
    }
  }

  pdfInput.addEventListener('change', clear);
  pdfInput.addEventListener('sbuild:pdf-reading', clear);
  pdfInput.addEventListener('sbuild:pdf-read', fillLines);
  project.addEventListener('change', () => {
    version++;
    form.elements.consent.checked = false;
    ui().clear(result);
    submit.disabled = !lineList.childElementCount;
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const projectId = project.value;
    const lines = [...lineList.querySelectorAll('input:checked')]
      .map(input => ({ page: Number(input.dataset.page), text: input.value }));
    if (!projectId || !lines.length || !form.elements.consent.checked) {
      ui().text(result,'missingSelection');
      return;
    }
    const current = ++version;
    submit.disabled = true;
    ui().text(result,'pending');
    try {
      const { data, error } = await invoke({ projectId, lines });
      if (current !== version || project.value !== projectId) return;
      if (error || !Array.isArray(data?.items)) throw new Error();
      const categories = new Set(['painting','plaster','electrical','plumbing','concrete','roofing','flooring','masonry','material','other']);
      const classified = data.items.filter(item => categories.has(item?.category) &&
        lines.some(line => line.page === item.page && line.text === item.text));
      if (!classified.length) ui().text(result,'empty');
      else ui().text(result,'results',translate=>({message:classified.map(item=>
        translate('estimateClassifier.resultLine',{page:item.page,message:item.text,
          name:translate('estimateClassifier.'+item.category)})).join('\n')}));
    } catch {
      if (current === version) ui().text(result,'unavailable');
    } finally {
      if (current === version) submit.disabled = false;
    }
  });

  return function update(availableProjects) {
    const pending = project.value;
    panel.classList.toggle('hidden', !availableProjects.length);
    const placeholder = new Option('Оберіть об’єкт', '');
    ui().text(placeholder,'chooseProject');
    project.replaceChildren(placeholder, ...availableProjects.map(row => new Option(row.name, row.id)));
    const retainsSelected = availableProjects.some(row => row.id === pending);
    if (retainsSelected) project.value = pending;
    if (!availableProjects.length || (pending && !retainsSelected)) clear();
  };
}

export function mountProjectEstimateImports(db, getState) {
  return mountEstimateImportPanel({
    db, getState, panel: document.getElementById('estimateImportPanel'),
    editor: {
      rows: () => rows.map(row => !restoredRows.has(row) && row.page && row.basis?.description
        ? { ...row, source: row.basis.description } : row),
      clear: resetPdfEstimate,
      replace(saved) {
        resetPdfEstimate();
        for (const item of saved) {
          const row = {...item, kind:item.kind ?? '', approved:false, workerRate:'', customerRate:''};
          restoredRows.add(row);
          rows.push(row);
        }
        drawRows();
      },
    },
  });
}
