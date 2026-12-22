// A proposal borrows its values only from a locally parsed, still unchanged row.
// Link by exact excerpt and page; line numbers refer to the consented batch only.
const key = value => value.trim().normalize('NFC').toLowerCase().replace(/\s+/gu,' ');
const sameItem = (a,b) => key(a.basis.label)===key(b.basis.label) &&
  key(a.roomLabel ?? '')===key(b.roomLabel ?? '');
const sameSource = (row,line) => row.page===line.page && row.source===line.text;

export function estimateProposals({lines,rows,references,pdfHash,response}) {
  if (!/^[a-f0-9]{64}$/u.test(pdfHash) || response?.mode!=='estimate-v1' ||
      !Array.isArray(response.items) || response.items.length!==lines.length) throw Error('Invalid estimate response');
  const parsed = rows.filter(r=>r.page && !r.measurement && r.basis?.label && r.source);
  return lines.map((line,index)=>{
    const item = response.items[index];
    const blocked = reason=>({line,reason});
    if (item?.line!==index || item.page!==line.page || item.text!==line.text) return blocked('ambiguous');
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
