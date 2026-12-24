import { getAppLanguage, localizedUi, translateAppText } from './app-language.js';

function make(doc,tag,text) {
  const element=doc.createElement(tag);
  if (text) element.textContent=text;
  return element;
}

export function mountIndividualRate({ db, container, report, isCurrent, reload }) {
  const doc=container.ownerDocument, details=make(doc,'details'), form=make(doc,'form');
  const ui=localizedUi(doc,'individualReportRateUi');
  const caption=(tag,key)=>{const node=make(doc,tag);ui.text(node,key);return node;};
  const message=make(doc,'p'); message.setAttribute('role','status');
  const rateLabel=make(doc,'label');
  const rate=make(doc,'input'); rate.type='text'; rate.inputMode='decimal'; rate.required=true;
  rate.value=report.worker_rate==null ? '' : String(report.worker_rate); rate.maxLength=13;
  const reasonLabel=make(doc,'label');
  const reason=make(doc,'input'); reason.maxLength=500;reason.required=true;
  const commit=caption('button','save');commit.type='submit';
  let attempt;
  rateLabel.append(caption('span','rate'),rate);reasonLabel.append(caption('span','reason'),reason);form.append(rateLabel,reasonLabel,commit);
  details.append(caption('summary','section'),form,message);container.append(details);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(commit.disabled||!isCurrent()) return;
    const value=rate.value.trim().replace(',','.'), note=reason.value.trim();
    if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(value)||!note){
      ui.text(message,'invalid');
      return;
    }
    if(!window.confirm(getAppLanguage(doc)?.translate('individualReportRateUi.confirm')??translateAppText('uk','individualReportRateUi.confirm')))return;
    const fields={p_project_id:report.project_id,p_report_id:report.id,
      p_expected_rate:report.worker_rate??null,p_worker_rate:value,p_reason:note};
    const signature=JSON.stringify(fields);
    if(attempt?.signature!==signature)attempt={signature,id:crypto.randomUUID()};
    commit.disabled=true;
    try{
      const result=await db.rpc('sbuild_set_preapproval_worker_report_rate',{ ...fields,p_operation_id:attempt.id });
      if(!isCurrent()) return;
      if(result.error?.code==='40001'){
        ui.text(message,'stale');
        return;
      }
      if(result.error?.code==='23514'){
        ui.text(message,'locked');
        return;
      }
      if(result.error||result.data!==attempt.id)throw Error();
      ui.text(message,'saved');
      await reload();
    }catch{if(isCurrent())ui.text(message,'unconfirmed');}
    finally{if(isCurrent())commit.disabled=false;}
  };
}
