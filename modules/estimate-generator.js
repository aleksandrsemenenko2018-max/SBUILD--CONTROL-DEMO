// A proposal borrows its values only from a locally parsed, still unchanged row.
// Link by exact excerpt and page; line numbers refer to the consented batch only.
const key = value => value.trim().normalize('NFC').toLowerCase().replace(/\s+/gu,' ');
const sameItem = (a,b) => key(a.basis.label)===key(b.basis.label) &&
  key(a.roomLabel ?? '')===key(b.roomLabel ?? '');
const sameSource = (row,line) => row.page===line.page && row.source===line.text;

function review({lines,rows,references,pdfHash},response) {
  if (!/^[a-f0-9]{64}$/u.test(pdfHash)) throw Error('Invalid source');
  const parsed = rows.filter(r=>r.page && !r.measurement && r.basis?.label && r.source);
  return lines.map((line,index)=>{
    const item = response?.[index];
    const blocked = reason=>({line,reason});
    const note = references.find(r=>sameSource(r,line));
    if (note) {
      if (note.dimensionIssue?.issue==='conflict') return blocked('conflict');
      if (note.dimensionIssue?.issue==='missing') return blocked('missing');
      return blocked(note.reason==='number'?'ambiguous':'missing');
    }
    const matches = parsed.filter(row=>sameSource(row,line));
    if (matches.length!==1) return blocked('ambiguous');
    const row = matches[0];
    const {label,quantity,unit,description} = row.basis;
    // Conflicts in unselected rows must also prevent a suggestion; those rows
    // remain client-side even when the selected batch goes to the provider.
    const siblings = parsed.filter(r=>r!==row && sameItem(row,r));
    if (siblings.some(r=>r.basis.quantity!==quantity || r.basis.unit!==unit)) return blocked('conflict');
    if (siblings.length) return blocked('ambiguous');
    if (row.approved || row.workerRate || row.customerRate || row.quantity!==quantity ||
        row.label!==label || row.unit!==unit || !Number.isFinite(quantity) || quantity<=0 ||
        !unit || !description || description.includes('estimate-v1')) return blocked('edited');
    const text=label.replace(/^(?:material|матеріал)\s*:\s*/iu,'').trim();
    if (!/^\p{L}[\p{L}\p{M} ’'-]{0,119}$/u.test(text)) return blocked('ambiguous');
    if (!response) return {name:{page:line.page,text},index};
    if (!item) return blocked('ambiguous');
    if (item.decision!=='work' && item.decision!=='material') {
      return blocked(['missing','ambiguous','conflict','unrelated'].includes(item.decision) ? item.decision : 'ambiguous');
    }
    if (item.decision==='work' && /^(?:матеріал|material)\s*:/iu.test(label)) return blocked('conflict');
    const source = description+' · estimate-v1 · PDF SHA-256 '+pdfHash+' · с. '+line.page;
    return {line, rowIndex:rows.indexOf(row), draft:{
      label,quantity,unit,kind:item.decision,page:line.page,source:row.source,
      basis:{label,quantity,unit,description:source},
      ...(row.roomSource && row.roomLabel ? {roomSource:row.roomSource,roomLabel:row.roomLabel} : {}),
      approved:false,workerRate:'',customerRate:''
    }};
  });
}

// Keep source excerpts, room labels, measurements, coordinates and prices local.
export async function requestEstimate(context,invoke) {
  if (context.ownerConsent!==true) throw Error('Consent required');
  const selected=review(context).filter(item=>item.name);
  const decisions=[];
  if (!selected.length) return {proposals:review(context,decisions),tokens:null};
  const {data,error}=await invoke({mode:'estimate-v1',projectId:context.projectId,ownerConsent:true,
    pdfSha256:context.pdfHash,lines:selected.map(item=>item.name)});
  if (error || data?.mode!=='estimate-v1' || data.pdfSha256!==context.pdfHash ||
      !Array.isArray(data.items) || data.items.length!==selected.length) throw Error('Invalid estimate response');
  for (const [i,{index,name}] of selected.entries()) {
    const item=data.items[i];
    if (item?.line!==i || item.page!==name.page || item.text!==name.text) throw Error('Source mismatch');
    decisions[index]=item;
  }
  return {proposals:review(context,decisions),tokens:data.tokens};
}

export function applyConfirmed(rows,choices) {
  const selected=choices.filter(p=>p.check.checked===true);
  for (const {rowIndex,draft} of selected) {
    const row=rows[rowIndex];
    if (!row || row.approved || row.workerRate || row.customerRate || !draft ||
        row.label!==draft.label || row.quantity!==draft.quantity || row.unit!==draft.unit ||
        row.source!==draft.source || row.page!==draft.page) throw Error('Edited source');
  }
  for (const {rowIndex,draft} of selected) Object.assign(rows[rowIndex],draft);
  return selected.length;
}
