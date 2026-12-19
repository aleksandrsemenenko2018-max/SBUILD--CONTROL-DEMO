function make(doc,tag,text) {
  const element=doc.createElement(tag);
  if (text) element.textContent=text;
  return element;
}

export function mountIndividualRate({ db, container, report, isCurrent, reload }) {
  const doc=container.ownerDocument, details=make(doc,'details'), form=make(doc,'form');
  const message=make(doc,'p'); message.setAttribute('role','status');
  const rateLabel=make(doc,'label','Розцінка працівника, грн за одиницю');
  const rate=make(doc,'input'); rate.type='text'; rate.inputMode='decimal'; rate.required=true;
  rate.value=report.worker_rate==null ? '' : String(report.worker_rate); rate.maxLength=13;
  const reasonLabel=make(doc,'label','Підстава узгодженої розцінки');
  const reason=make(doc,'input'); reason.maxLength=500;reason.required=true;
  const commit=make(doc,'button','Зберегти розцінку до погодження');commit.type='submit';
  let attempt;
  rateLabel.append(rate);reasonLabel.append(reason);form.append(rateLabel,reasonLabel,commit);
  details.append(make(doc,'summary','Узгодити індивідуальну розцінку'),form,message);container.append(details);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(commit.disabled||!isCurrent()) return;
    const value=rate.value.trim().replace(',','.'), note=reason.value.trim();
    if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(value)||!note){
      message.textContent='Введіть суму з точністю до копійки й підставу.';
      return;
    }
    if(!window.confirm('Зберегти розцінку тільки для цього звіту, без затвердження та виплати?'))return;
    const fields={p_project_id:report.project_id,p_report_id:report.id,
      p_expected_rate:report.worker_rate??null,p_worker_rate:value,p_reason:note};
    const signature=JSON.stringify(fields);
    if(attempt?.signature!==signature)attempt={signature,id:crypto.randomUUID()};
    commit.disabled=true;
    try{
      const result=await db.rpc('sbuild_set_preapproval_worker_report_rate',{ ...fields,p_operation_id:attempt.id });
      if(!isCurrent()) return;
      if(result.error?.code==='40001'){
        message.textContent='Розцінка змінилася. Оновіть звіт перед новою спробою.';
        return;
      }
      if(result.error?.code==='23514'){
        message.textContent='Звіт уже погоджено або в кошторисі зафіксована інша ставка.';
        return;
      }
      if(result.error||result.data!==attempt.id)throw Error();
      message.textContent='Розцінку збережено. Виплату не проведено.';
      await reload();
    }catch{if(isCurrent())message.textContent='Не вдалося підтвердити запис. Повторіть спробу.';}
    finally{if(isCurrent())commit.disabled=false;}
  };
}
