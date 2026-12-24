import { localizedUi } from './app-language.js';

const id = x => typeof x === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const cents = x => typeof x === 'string' && /^[1-9][0-9]{0,15}$/.test(x) && BigInt(x)<=9007199254740991n;
const currencies = ['UAH','USD','EUR','PLN'];
const display = x => x.padStart(3,'0').slice(0,-2)+','+x.padStart(3,'0').slice(-2);
export function expenseEvidenceRequest({scope, context, expenseId, chargeId, currency, noReceiptReason, operationId, confirmed}) {
  if (!scope || context?.projectId !== scope.projectId || context.reportId !== scope.reportId || context.status !== 'available'
      || !id(scope.projectId) || !id(scope.reportId) || !id(expenseId) || !id(chargeId) || !id(operationId)
      || !currencies.includes(currency) || confirmed !== true) return null;
  const expense = Array.isArray(context.expenses) && context.expenses.find(x=>x.expenseId===expenseId);
  const charge = Array.isArray(context.charges) && context.charges.find(x=>x.chargeId===chargeId);
  if (!expense || !charge || !cents(expense.actualCents) || !cents(charge.chargeCents)
      || typeof expense.sourceVersion!=='string' || !expense.sourceVersion || typeof expense.hasReceipt!=='boolean') return null;
  const reason = typeof noReceiptReason==='string' ? noReceiptReason.trim() : '';
  if (expense.hasReceipt ? Boolean(reason) : !reason || reason.length>500) return null;
  return {p_project_id:scope.projectId,p_report_id:scope.reportId,p_charge_id:chargeId,p_expense_id:expenseId,
    p_source_version:expense.sourceVersion,p_actual_currency:currency,p_no_receipt_reason:reason||null,
    p_operation_id:operationId,p_confirm:true};
}

export function mountClientReportExpenseEvidence({sb, host, getScope, operationId=()=>crypto.randomUUID()}) {
  const ui=localizedUi(host.ownerDocument,'clientExpenseEvidence');
  const element = (name,text='')=>{
    const el=host.ownerDocument.createElement(name); el.textContent=text; return el;
  };
  const caption=(tag,key)=>{const node=element(tag);ui.text(node,key);return node;};
  const box=element('section'), title=caption('h4','title');
  const status=element('p'), attached=element('ul'), form=element('form');
  status.setAttribute('role','status');
  const reload=caption('button','open'); reload.type='button';
  const expense=element('select'), charge=element('select'), currency=element('select'), reason=element('textarea');
  const confirm=element('input'); confirm.type='checkbox';
  const send=caption('button','submit'); send.type='submit';
  const label=(key,child)=>{const el=element('label');el.append(caption('span',key),child);return el;};
  reason.maxLength=500;
  form.append(label('actualAmount',expense),label('chargeAmount',charge),
    label('actualCurrency',currency),label('reason',reason),
    label('confirm',confirm),send);
  box.append(title,status,reload,attached,form);host.append(box);
  let stamp=0, current=null, context=null, scopeAtLoad=null;
  const pending=new Map(), inFlight=new Set();
  const key=s=>s&&[s.actor,s.projectId,s.start,s.end,s.reportId].join('|');
  const scope=()=>{const fresh=getScope();return fresh&&current&&key({...fresh,reportId:current.reportId})===key(current)?current:null;};
  const live=(s,n)=>n===stamp&&key(scope())===key(s);
  const reset=()=>{++stamp;current=null;scopeAtLoad=null;context=null;box.hidden=true;form.hidden=true;ui.clear(status);attached.replaceChildren();};
  const show=(next)=>{reset();current=next;box.hidden=false;};
  function options(select,captionKey,items){
    select.replaceChildren();
    const prompt=caption('option',captionKey);prompt.value='';select.append(prompt);
    for(const [v,s] of items){const o=element('option',s);o.value=v;select.append(o);}
    select.value='';
  }
  function enable(on) {
    for(const field of [expense,charge,currency,reason,confirm,send]) field.disabled=!on;
  }
  async function load(message='') {
    const s=scope(), n=++stamp;
    if(!s)return;
    context=null;scopeAtLoad=null;form.hidden=true;attached.replaceChildren();ui.plain(status,'Завантаження…');
    try {
      const {data,error}=await sb.rpc('sbuild_client_report_expense_evidence_context',
        {p_project_id:s.projectId,p_report_id:s.reportId},{get:true});
      if(!live(s,n))return;
      if(error||data?.projectId!==s.projectId||data.reportId!==s.reportId||data.status!=='available'
          ||!Array.isArray(data.charges)||!Array.isArray(data.expenses)||!Array.isArray(data.approved))throw Error();
      context=data;scopeAtLoad=s;
      for(const row of data.approved) {
        if(!id(row?.chargeId)||!id(row.expenseId))continue;
        const active=row.status==='approved'&&cents(row.actualCents)&&cents(row.chargeCents)&&currencies.includes(row.actualCurrency);
        attached.append(element('li',active?row.chargeId+' · Фактична витрата '+display(row.actualCents)+' '+row.actualCurrency+
          ' (валюта підтверджена власником) · Сума виданого рядка '+display(row.chargeCents):row.chargeId+' · Попередня прив’язка недоступна.'));
      }
      const expenses=data.expenses.filter(x=>id(x?.expenseId)&&cents(x.actualCents));
      const charges=data.charges.filter(x=>id(x?.chargeId)&&cents(x.chargeCents));
      options(expense,'chooseExpense',expenses.map(x=>[x.expenseId,x.incurredOn+' · '+x.description+' · '+display(x.actualCents)]));
      options(charge,'chooseCharge',charges.map(x=>[x.chargeId,x.description+' · '+display(x.chargeCents)]));
      options(currency,'chooseCurrency',currencies.map(x=>[x,x]));
      reason.value='';confirm.checked=false;
      const retry=pending.get(key(s));
      form.hidden=!retry&&(!expenses.length||!charges.length);
      enable(!retry);
      if(retry){send.disabled=inFlight.has(key(s));ui.text(send,'retry');}
      else ui.text(send,'submit');
      ui.text(status,message||(retry?'retryPending':form.hidden?'empty':'unchanged'));
    } catch { if(live(s,n))ui.text(status,'unavailable'); }
  }
  reload.addEventListener('click',()=>load());
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const s=scope(), k=key(s), n=stamp;
    if(!s||key(scopeAtLoad)!==k||inFlight.has(k))return;
    const req=pending.get(k)||expenseEvidenceRequest({scope:s,context,expenseId:expense.value,chargeId:charge.value,
      currency:currency.value,noReceiptReason:reason.value,operationId:operationId(),confirmed:confirm.checked});
    if(!req){ui.text(status,'invalidSelection');return;}
    pending.set(k,req);inFlight.add(k);enable(false);
    ui.plain(status,'Очікуємо підтвердження…');
    try {
      const {data,error}=await sb.rpc('sbuild_confirm_client_report_expense_evidence',req);
      if(error)throw error;
      if(data!==req.p_operation_id)throw Error();
      pending.delete(k);
      if(live(s,n))await load('saved');
    } catch(error) {
      if(['23514','23505','42501'].includes(error?.code)) {
        pending.delete(k);
        if(live(s,n))await load('rejected');
      } else if(live(s,n)) {
        ui.text(status,'notConfirmed');
        send.disabled=false;ui.text(send,'retry');
      }
    } finally { inFlight.delete(k); }
  });
  reset();
  return {show,reset};
}
