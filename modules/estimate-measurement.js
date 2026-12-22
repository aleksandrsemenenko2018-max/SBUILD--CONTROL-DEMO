import {checkCalibration,footprint} from './plan-geometry.js';
// PDF user-space coordinates, before rotation and display zoom. Never serialize a File.
const positive = n => Number.isFinite(n) && n > 0;
const point = p => Array.isArray(p) && p.length===2 && p.every(Number.isFinite);
const path = (p,min,max) => Array.isArray(p) && p.length>=min && p.length<=max && p.every(point);
const units = new Set(['м.п.','м²','м³']);

export function reviewedInputs(row) {
  return {quantity:Number(row.quantity),unit:row.unit.trim(),label:row.label.trim(),kind:row.kind};
}

export function validMeasurement(m, row) {
  if (!m || m.schema!==1 || !/^[a-f0-9]{64}$/.test(m.pdfSha256) ||
      !Number.isSafeInteger(m.page) || m.page<1 || row.page!==m.page ||
      typeof m.id!=='string' || !/^M[1-9]\d*\.[1-9]\d*$/.test(m.id) || !m.id.startsWith('M'+m.page+'.') ||
      !units.has(m.unit) || !path(m.scale?.points,2,2) || !positive(m.scale.metres) ||
      !path(m.points,m.unit==='м.п.'?2:3,m.unit==='м.п.'?2:32) ||
      (m.unit==='м³' ? !positive(m.depthMetres) : m.depthMetres!==null) ||
      m.verified!==true || !positive(m.review?.quantity) || m.review.unit!==m.unit) return false;
  const scan = m.scale.scanCheck;
  if (scan!==undefined && (!path(scan?.points,2,2) || checkCalibration(m.scale,scan))) return false;
  if (m.rings!==undefined && (m.unit==='м.п.' || !Array.isArray(m.rings) ||
      !m.rings.length || m.rings.length>15 || !m.rings.every(r=>path(r?.points,3,32)) ||
      footprint(m.points,m.rings).error)) return false;
  const [a,b] = m.scale.points;
  return (a[0]!==b[0] || a[1]!==b[1]) &&
    Object.entries(reviewedInputs(row)).every(([key,value])=>m.review[key]===value);
}

export function binding(projectId,importId,version,index) {
  return {projectId,importId,version,row:index+1};
}

// Never attach geometry on a stale, malformed or cross-version response.
// Reject before replacing the current draft; do not silently strip unknown versions.
export function unpackMeasurements(snapshot) {
  if (!Array.isArray(snapshot?.rows) || !snapshot.rows.some(row=>row?.measurement!=null)) return snapshot;
  const rows = snapshot.rows.map((row,index)=>{
    if (row.measurement==null) return row;
    const {binding:stored,...measurement} = row.measurement;
    const expected = binding(snapshot.project_id,snapshot.import_id,snapshot.version,index);
    if (!validMeasurement(measurement,row) ||
        !Object.entries(expected).every(([key,value])=>stored?.[key]===value)) {
      throw Object.assign(new Error('Invalid measurement snapshot'),{estimateVersionKey:'invalidSnapshot'});
    }
    return {...row,measurement,measurementVerified:true};
  });
  return {...snapshot,rows};
}

export function matchesPage(m,hash,page,viewport) {
  if (!hash || m.pdfSha256!==hash || m.page!==page) return false;
  const extra = m.rings?.flatMap(r=>r.points) ?? [];
  const check = m.scale.scanCheck?.points ?? [];
  return [...m.points,...m.scale.points,...extra,...check].every(point=>{
    const [x,y] = viewport.convertToViewportPoint(...point);
    return x>=-0.001 && x<=viewport.width+0.001 && y>=-0.001 && y<=viewport.height+0.001;
  });
}
