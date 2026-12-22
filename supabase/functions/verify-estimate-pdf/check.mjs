import * as worker from '../../../modules/vendor-pdfjs-worker.js';
// Include the worker in the Edge bundle without dynamic filesystem access.
globalThis.pdfjsWorker=worker;
import {distance,footprint} from '../../../modules/plan-geometry.js';
import {validMeasurement,matchesPage} from '../../../modules/estimate-measurement.js';
import {loadPdfJs} from '../../../modules/local-pdfjs.js';

function requireValid(ok) {
  if (!ok) throw new Error('Unverified PDF measurement');
}

// Read only the catalog path selected under the caller's RLS, never a supplied URL.
export async function verifyDocument(bytes,doc,marks) {
  requireValid(bytes.length===Number(doc.file_size) && bytes.length<=15728640);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  const api=await loadPdfJs();
  const task=api.getDocument({data:Uint8Array.from(bytes),isEvalSupported:false,disableFontFace:true,
    useSystemFonts:false,stopAtErrors:true,maxImageSize:16000000});
  try {
    const pdf=await task.promise;
    const scans=new Map();
    const images=new Set(Object.entries(api.OPS).filter(([key])=>/^paint(?:Inline)?Image/.test(key)).map(([,id])=>id));
    for (const m of marks) {
      requireValid(m.document.pdfId===doc.id && m.document.projectId===doc.project_id &&
        m.binding.projectId===doc.project_id && m.document.roomId===doc.room_id &&
        m.page<=pdf.numPages && validMeasurement(m,{...m.review,page:m.page}));
      const page=await pdf.getPage(m.page);
      requireValid(matchesPage(m,hash,m.page,page.getViewport({scale:1})));
      if (!scans.has(m.page)) scans.set(m.page,(await page.getOperatorList()).fnArray.some(op=>images.has(op)));
      requireValid(!scans.get(m.page) || m.scale.scanCheck);
      const ratio=m.scale.metres/distance(...m.scale.points);
      const shape=m.unit==='м.п.' ? null : footprint(m.points,m.rings??[]);
      requireValid(!shape?.error);
      const amount=shape ? shape.area*ratio**2*(m.depthMetres??1) : distance(...m.points)*ratio;
      requireValid(Number.isFinite(amount) && Math.round(amount*1e6)/1e6===m.review.quantity);
    }
  } finally { await task.destroy(); }
}

export async function verifyBatch({marks,operation},source) {
  requireValid(Array.isArray(marks) && marks.length>0 && marks.length<=500 && operation);
  const groups=new Map();
  for(const m of marks) {
    const id=m.document?.pdfId;
    requireValid(typeof id==='string' && /^[a-f0-9-]{36}$/i.test(id));
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(m);
  }
  for(const [id,list] of groups) {
    const doc=await source.catalog(id);
    requireValid(doc.id===id && doc.file_size<=15728640 && doc.project_id===list[0].binding.projectId);
    await verifyDocument(await source.download(doc.storage_path),doc,list);
  }
  await source.record(operation,marks);
}
