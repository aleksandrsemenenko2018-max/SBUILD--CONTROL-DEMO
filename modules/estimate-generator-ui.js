import {estimateProposals} from './estimate-generator.js';
import {localizedUi} from './app-language.js';

export function mountEstimateGenerator({panel,form,lineList,project,invoke,getRows,getReferences,getFile,drawRows}) {
  const doc = panel.ownerDocument;
  const ui = () => localizedUi(doc,'estimateGenerate');
  const node = (tag,text)=>{
    const el = doc.createElement(tag);
    if (tag==='button') el.type='button';
    if (text) ui().text(el,text);
    return el;
  };
  const consent = node('input');
  consent.type='checkbox';
  const permission = node('label');
  permission.append(consent,node('span','consent'));
  const submit = node('button','submit');
  const result = node('div');
  result.setAttribute('aria-live','polite');
  const section = node('section');
  section.dataset.estimateGeneration='';
  section.append(permission,submit,result);
  let generation = 0;
  let hash;
  let busy = false;
  const sourceRows = () => getRows().filter(row=>!row.measurement && row.page && row.source);
  const selected = ()=>Array.from(lineList.querySelectorAll('input:checked'),input=>({
    page:Number(input.dataset.page),text:input.value
  }));
  const draftProject = doc.querySelector('[data-estimate-project]');
  function invalidate() {
    generation++;
    result.replaceChildren();
    consent.checked=false;
  }
  function clear() {
    hash=null;
    section.remove();
    invalidate();
  }
  function prepare(pdfHash) {
    clear();
    hash=pdfHash;
    panel.append(section);
  }
  clear();
  lineList.addEventListener('change',invalidate);
  project.addEventListener('change',invalidate);
  draftProject?.addEventListener('change',invalidate);
  consent.addEventListener('change',()=>{ generation++; result.replaceChildren(); });
  form.addEventListener('submit',invalidate);

  submit.addEventListener('click',async()=>{
    const request=++generation;
    const file=getFile(), pid=project.value, lines=selected();
    result.replaceChildren();
    if (busy || !file || !hash || !pid || !lines.length || !consent.checked ||
        (draftProject?.value && draftProject.value!==pid)) {
      result.append(node('p','incomplete'));
      return;
    }
    const snapshot=JSON.stringify(getRows());
    const before=sourceRows();
    const current=()=>request===generation && project.value===pid && file===getFile() &&
      consent.checked && JSON.stringify(lines)===JSON.stringify(selected());
    const unchanged=()=>{
      const active=sourceRows();
      return snapshot===JSON.stringify(getRows()) && before.every((row,i)=>active[i]===row);
    };
    busy=submit.disabled=true;
    result.append(node('p','pending'));
    try {
      const {data,error}=await invoke({mode:'estimate-v1',projectId:pid,lines});
      if (!current()) return;
      if (error) throw Error();
      if (!unchanged()) { result.replaceChildren(node('p','changed')); return; }
      const proposals=estimateProposals({lines,rows:getRows(),references:getReferences(),pdfHash:hash,response:data});
      const usage=node('p');
      const counts=[data.tokens?.input,data.tokens?.output];
      if (counts.every(n=>Number.isSafeInteger(n) && n>=0))
        ui().text(usage,'tokens',{input:counts[0],output:counts[1]});
      else ui().text(usage,'unmetered');
      result.replaceChildren(node('p','review'),usage);
      const accepted=[];
      for (const {line,reason,draft,rowIndex} of proposals) {
        const label=node(reason?'p':'label');
        label.dataset.decision=reason ?? 'proposal';
        const caption=node('span');
        if (reason) {
          ui().text(caption,reason,{page:line.page,source:line.text});
        } else {
          const check=node('input');
          check.type='checkbox';
          accepted.push({check,draft,rowIndex});
          label.append(check);
          ui().text(caption,draft.kind,{page:line.page,source:line.text,quantity:draft.quantity,unit:draft.unit});
        }
        label.append(caption);
        result.append(label);
      }
      if (!accepted.length) return;
      const apply=node('button','apply');
      apply.disabled=true;
      for (const {check} of accepted) check.onchange=()=>{ apply.disabled=!accepted.some(p=>p.check.checked); };
      apply.onclick=()=>{
        if (!current() || !unchanged()) { result.replaceChildren(node('p','changed')); return; }
        const confirmed=accepted.filter(p=>p.check.checked);
        if (!confirmed.length) return;
        // Resolve the original unapproved candidates in place. No duplication or automatic approval.
        for (const {rowIndex,draft} of confirmed) Object.assign(getRows()[rowIndex],draft);
        invalidate();
        drawRows();
        const message=node('p');
        ui().text(message,'applied',{count:confirmed.length,hash});
        message.style.overflowWrap='anywhere';
        result.append(message,usage);
      };
      result.append(apply);
    } catch {
      if (current()) result.replaceChildren(node('p','failed'));
    } finally {
      busy=submit.disabled=false;
    }
  });
  return {clear,prepare};
}
