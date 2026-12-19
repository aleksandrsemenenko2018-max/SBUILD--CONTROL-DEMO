import { getAppLanguage, mountAppLanguage } from './app-language.js';
import { approvedWorkAccrualCents } from './estimate-finance.js';

const wholeUAH = new Intl.NumberFormat('uk-UA');
const amount = cents => wholeUAH.format(cents / 100n) + ',' + String(cents % 100n).padStart(2,'0') + ' грн';
const optionalAccrual = (quantity,rate) => {
  try { return approvedWorkAccrualCents(quantity,rate); }
  catch { return null; }
};

export function mountInternalWorkReport(panel, getScope) {
  const doc = panel.ownerDocument;
  const i18n = getAppLanguage(doc) ?? mountAppLanguage({ document:doc });
  const output = panel.querySelector('[data-internal-work-table]');
  const status = panel.querySelector('[role=status]');
  const print = panel.querySelector('[data-internal-work-print]');
  const note = panel.querySelector('[data-internal-work-context]');
  let printable = null;
  const text = (node,key,params) => { i18n.setText(node,'internalWork.'+key,params); return node; };
  const element = (tag,value) => {
    const node = doc.createElement(tag);
    if (value !== undefined) node.textContent = value;
    return node;
  };
  function clearOutput() {
    printable=null;
    print.disabled=true;
    output.replaceChildren();
  }
  function reset({ loading=false } = {}) {
    clearOutput();
    panel.hidden=!loading;
    if (loading) text(status,'loading');
    else {
      panel.open=false;
      i18n.setPlainText(status,'');
    }
  }
  function render(project, reports) {
    clearOutput();
    const scope=getScope();
    panel.hidden=!project?.id || scope?.projectId!==project.id;
    if (panel.hidden) { reset(); return; }
    const ids=new Set();
    if (!Array.isArray(reports) || reports.some(row=>{
      if (!row?.id || ids.has(row.id) || row.project_id!==project.id || row.status!=='owner_approved') return true;
      ids.add(row.id);
      return false;
    })) {
      text(status,'unavailable');
      return;
    }
    if (!reports.length) { text(status,'empty'); return; }
    const table=element('table');
    table.append(text(element('caption'),'caption',{name:project.name}));
    for (const span of [4,2]) {
      const group=element('colgroup');
      group.span=span;
      table.append(group);
    }
    function separateCustomerSide(cell) {
      cell.style.borderInlineStart='2px solid currentColor';
      cell.style.paddingInlineStart='1rem';
    }
    function heading(row,key,scope='col',span=1,separate=false) {
      const cell=text(element('th'),key);
      cell.scope=scope;
      cell.colSpan=span;
      if (separate) separateCustomerSide(cell);
      row.append(cell);
    }
    const head=table.createTHead();
    const groups=head.insertRow();
    heading(groups,'workerGroup','colgroup',4);
    heading(groups,'customerGroup','colgroup',2,true);
    const columns=head.insertRow();
    for (const key of ['work','quantity','workerRate','accrued','rate','customerAmount']) heading(columns,key,'col',1,key==='rate');

    const body=table.createTBody();
    heading(body.insertRow(),'unclassified','rowgroup',6);
    let accruedTotal=0n, customerTotal=0n, missingAccrual=false, missingCustomer=false;
    const moneyCell = (row,cents) => {
      const cell=row.insertCell();
      if (cents===null) text(cell,'unknown');
      else cell.textContent=amount(cents);
    };
    for (const report of [...reports].sort((a,b)=>String(a.work_date).localeCompare(String(b.work_date))
      || String(a.id).localeCompare(String(b.id)))) {
      const accrued=optionalAccrual(report.quantity,report.worker_rate);
      const customer=optionalAccrual(report.quantity,report.client_rate);
      if (accrued===null) missingAccrual=true; else accruedTotal+=accrued;
      if (customer===null) missingCustomer=true; else customerTotal+=customer;
      const row=body.insertRow(), title=element('th',[report.work_date,report.description].filter(Boolean).join(' · '));
      title.scope='row';
      row.append(title);
      row.insertCell().textContent=String(report.quantity ?? '') + ' ' + String(report.unit ?? '');
      const workerRate=row.insertCell();
      if (accrued===null) text(workerRate,'unknown'); else workerRate.textContent=String(report.worker_rate);
      moneyCell(row,accrued);
      const rate=row.insertCell();
      separateCustomerSide(rate);
      if (customer===null) text(rate,'unknown'); else rate.textContent=String(report.client_rate);
      moneyCell(row,customer);
    }
    function addTotal(row,label) {
      heading(row,label,'row',3);
      moneyCell(row,missingAccrual ? null : accruedTotal);
      separateCustomerSide(row.insertCell());
      moneyCell(row,missingCustomer ? null : customerTotal);
    }
    addTotal(body.insertRow(),'groupTotal');
    addTotal(table.createTFoot().insertRow(),'total');
    output.append(table);
    printable={ scope, table };
    print.disabled=false;
    i18n.setPlainText(status,'');
  }
  print.onclick=()=>{
    const snapshot=printable;
    const current=()=>{
      const scope=getScope();
      return snapshot && printable===snapshot && panel.open && !panel.hidden &&
        scope?.actor===snapshot.scope.actor && scope.projectId===snapshot.scope.projectId &&
        scope.epoch===snapshot.scope.epoch && output.contains(snapshot.table);
    };
    if (!current()) return;
    const previousPopupError = status.getAttribute('data-i18n') === 'internalWork.printUnavailable';
    let popup;
    try {
      popup=doc.defaultView.open('','_blank');
      if (!popup) { text(status,'printUnavailable'); return; }
      popup.opener=null;
      if (!current()) { popup.close(); return; }
      const copy=popup.document;
      copy.documentElement.lang=i18n.language;
      copy.title=i18n.translate('internalWork.title');
      const style=copy.createElement('style');
      style.textContent='body{font:14px system-ui;color:#222;margin:2rem}table{width:100%;border-collapse:collapse}caption{text-align:left;font-weight:bold}th,td{padding:.4rem;border:1px solid #555}tbody td,tfoot td{text-align:right}tr{break-inside:avoid}@media print{body{margin:0}}';
      copy.head.append(style);
      copy.body.replaceChildren(copy.importNode(note,true),copy.importNode(snapshot.table,true));
      if (!current()) { popup.close(); return; }
      popup.focus();
      popup.print();
      if (previousPopupError && current() && status.getAttribute('data-i18n') === 'internalWork.printUnavailable') {
        i18n.setPlainText(status,'');
      }
    } catch {
      popup?.close();
      if (current()) text(status,'printUnavailable');
    }
  };
  return { reset, render };
}
