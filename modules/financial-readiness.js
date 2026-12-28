// A legacy zero has no evidence of consent. Positive finalized historical
// rates retain their existing meaning. Never put the other side in a client DTO.
export function approvedRate(row, side) {
  if (!['worker','client'].includes(side)) throw new TypeError('Unknown rate side');
  const state=row[side+'_price_status'];
  const raw=row[side+'_rate'];
  if (typeof raw!=='number' && !(typeof raw==='string' && /^\d+(?:\.\d+)?$/.test(raw))) return null;
  const price=Number(raw);
  if (!Number.isFinite(price) || price<0 || (state!==undefined && state!=='approved')) return null;
  if (state!=='approved' && (price===0 || row.status!=='owner_approved')) return null;
  return price;
}

export function reportReady(report) {
  if(!report || !Array.isArray(report.groups))return false;
  if(!report.groups.length && report.unpricedCount===undefined && report.knownTotal===undefined)return true;
  if(report.unpricedCount!==0)return false;
  let sum=0;
  for(const [,lines] of report.groups){
    for(const {subtotal} of lines){
      if(!Number.isSafeInteger(subtotal)||subtotal<0)return false;
      sum+=subtotal;
    }
  }
  return Number.isSafeInteger(sum) && sum===report.knownTotal;
}
export function requireFinalReport(report) {
  if(!reportReady(report))throw new Error('Чернетка. Для остаточного звіту підтвердьте всі ціни замовника.');
}

// The client projection receives no worker identity, rate or issue text.
export function clientDraftWork(work, review) {
  if (!Array.isArray(review?.reviewedPrices) || !Array.isArray(review.pending)) throw Error('Не вдалося перевірити ціни.');
  const confirmed=new Map(review.reviewedPrices.map(({id,rate,quantity})=>[id,{rate,quantity}]));
  const current=work.filter(row=>row.status==='owner_approved');
  if(confirmed.size!==review.reviewedPrices.length || confirmed.size!==current.length ||
     new Set(current.map(row=>row.id)).size!==current.length ||
     current.some(row=>!confirmed.has(row.id) || confirmed.get(row.id).quantity!==Number(row.quantity)))
    throw Error('Склад звіту змінився. Повторіть перегляд.');
  const rows=current.map(row=>{
    const price=approvedRate({...row,client_price_status:'approved'},'client');
    const {id,work_date,zone_id,description,quantity,unit,status,client_rate}=row;
    return {id,work_date,zone_id,description,quantity,unit,status,client_rate,client_price_status:price!==null && confirmed.get(row.id)?.rate===price?'approved':'undefined'};
  });
  for(const {id,work_date,zone_id,description,quantity,unit} of review.pending) {
    rows.push({id,work_date,zone_id,description,quantity,unit,status:'volume_only',client_rate:null,client_price_status:'undefined'});
  }
  return rows;
}

// Published lines stay frozen. Unfinished work is a separate draft section.
export function withPendingVolumes(report,review){
  if(!Array.isArray(review?.pending)||!Array.isArray(review.reviewedPrices))throw Error('Перевірка цін недоступна.');
  const open=[...review.pending,...review.reviewedPrices.filter(row=>row.rate==null||row.published!==true)];
  if(!open.length)return report;
  const rows=open.map(({id,description,quantity,unit,work_date})=>({
    id,description:description||'Робота без погодження',quantity:String(quantity),unit,date:work_date,subtotal:null
  }));
  return {...report,groups:[...report.groups,['Очікують погодження або публікації',rows]],
    unpricedCount:report.unpricedCount+rows.length};
}

export function reviewFingerprint(review){
  if(!Array.isArray(review?.pending)||review.pending.length||!Array.isArray(review.reviewedPrices)||
    review.reviewedPrices.some(r=>!r.id||r.rate==null||!Number.isFinite(r.rate)||r.rate<0||!(r.quantity>0)))return null;
  return JSON.stringify(review.reviewedPrices.map(r=>[r.id,r.rate,r.quantity,r.published]).sort());
}
