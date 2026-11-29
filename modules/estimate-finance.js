function number(value) {
 if(value===null || value===undefined || value==="") throw new Error("Missing numeric value");
 const n=Number(value); if(!Number.isFinite(n)||n<0) throw new Error("Invalid numeric value"); return n;
}
const money=n=>Math.round((n+Number.EPSILON)*100)/100;
export function estimateLine(row){
 const quantity=number(row.quantity), workerRate=number(row.worker_rate), clientRate=number(row.client_rate);
 const laborCost=money(quantity*workerRate), revenue=money(quantity*clientRate);
 return {...row,quantity,laborCost,revenue,margin:money(revenue-laborCost)};
}
export function materialLine(row){
 const quantity=number(row.quantity),cost=money(quantity*number(row.purchase_price)),revenue=money(quantity*number(row.customer_price));
 return {cost,revenue,margin:money(revenue-cost)};
}
export function planFact(planned,actual){
 const plan=number(planned),fact=number(actual);
 return {plan,fact,remaining:Math.max(0,plan-fact),overrun:Math.max(0,fact-plan),percent:plan?fact/plan*100:null};
}
export function summarizeApproved(rows,approvedStatuses){
 if(!Array.isArray(approvedStatuses)||!approvedStatuses.length) throw new Error("Explicit approved statuses required");
 const totals=rows.filter(r=>approvedStatuses.includes(r.status)).map(estimateLine).reduce((a,r)=>({laborCost:a.laborCost+r.laborCost,revenue:a.revenue+r.revenue}),{laborCost:0,revenue:0});
 return {laborCost:money(totals.laborCost),revenue:money(totals.revenue),laborMargin:money(totals.revenue-totals.laborCost)};
}
export function plasterConsumption(area,thicknessMm,kgPerMmM2,bagKg,wastePercent=0){
 const bag=number(bagKg); if(!bag)throw new Error("Bag weight must be positive");
 const kg=number(area)*number(thicknessMm)*number(kgPerMmM2)*(1+number(wastePercent)/100);
 return {kg,bags:Math.ceil(kg/bag)};
}

export function summarizeProjectFinance(approvedWork, expenseTotal, payoutRecords) {
 const safeMoney=value=>Number.isFinite(value)&&Number.isFinite(value*100)?money(value):null;
 const approved=approvedWork?.filter(row=>row.status==="owner_approved");
 function totalRate(rateKey) {
  if(!approved)return null;
  try {
   return safeMoney(approved.reduce((total,row)=>total+money(number(row.quantity)*number(row[rateKey])),0));
  } catch {
   return null;
  }
 }
 function payoutTotal(status) {
  if(!payoutRecords)return null;
  try {
   return safeMoney(payoutRecords.filter(row=>row.status===status).reduce((total,row)=>total+number(row.amount),0));
  } catch {
   return null;
  }
 }
 const revenue=totalRate("client_rate"),laborCost=totalRate("worker_rate");
 let expenseCost=null;
 try { expenseCost=safeMoney(number(expenseTotal)); } catch {}
 const totalCost=laborCost===null||expenseCost===null?null:safeMoney(laborCost+expenseCost);
 const margin=revenue===null||totalCost===null?null:safeMoney(revenue-totalCost);
 const ratio=denominator=>margin===null||!denominator?null:margin/denominator;
 return {revenue,laborCost,expenseCost,totalCost,margin,marginRate:ratio(revenue),costReturn:ratio(totalCost),
  paid:payoutTotal("paid"),planned:payoutTotal("planned")};
}

// Projection uses only explicitly scheduled cash movements in integer minor units.
export function projectCashFlow(openingCents, movements) {
 const cents = value => {
  if (!Number.isSafeInteger(value)) throw new RangeError('Cash amounts must use integer minor units.');
  return BigInt(value);
 };
 const byDate = new Map();
 let balance = cents(openingCents);
 for (const { date, direction, amountCents } of movements) {
  const parsed = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date) : null;
  if (!parsed || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== date) {
   throw new RangeError('A valid scheduled date is required.');
  }
  const amount = cents(amountCents);
  if (amount <= 0n || !['inflow', 'outflow'].includes(direction)) throw new RangeError('Invalid cash movement.');
  const day = byDate.get(date) ?? { inflow: 0n, outflow: 0n };
  day[direction] += amount;
  byDate.set(date, day);
 }
 return [...byDate].sort(([left], [right]) => left.localeCompare(right)).map(([date, day]) => {
  balance += day.inflow - day.outflow;
  return { date, ...day, balance };
 });
}
