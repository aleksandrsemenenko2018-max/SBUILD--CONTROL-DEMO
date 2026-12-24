import {parseMoney} from './multicurrency.js';
import {companySettings} from './company-settings.js';
import {reportingTotal} from './currency-reporting.js';
function number(value) {
 if(value===null || value===undefined || (typeof value==="string" && !value.trim())) throw new Error("Missing numeric value");
 if(typeof value!=="number" && typeof value!=="string") throw new Error("Invalid numeric value");
 const n=Number(value); if(!Number.isFinite(n)||n<0) throw new Error("Invalid numeric value"); return n;
}
const money=n=>{
 const cents=Math.round((n+Number.EPSILON)*100);
 if(!Number.isSafeInteger(cents)) throw new Error("Invalid monetary range");
 return cents/100;
};
function decimalParts(value) {
 const [coefficient, exponent = '0'] = String(number(value)).split('e');
 const [whole, fraction = ''] = coefficient.split('.');
 return { significand: BigInt(whole + fraction), scale: Number(exponent) - fraction.length };
}
function costingCents(quantity, rate) {
 const units = decimalParts(quantity), price = decimalParts(rate);
 const product = units.significand * price.significand;
 const scale = units.scale + price.scale + 2;
 if (scale >= 0) return product * 10n ** BigInt(scale);
 const divisor = 10n ** BigInt(-scale);
 return (product * 2n + divisor) / (2n * divisor);
}
// Shared, row-level pricing from the same approved quantity and stored rate.
export function approvedWorkAccrualCents(quantity, rate) {
 return costingCents(quantity,rate);
}
// Mirror the accrual rule on report cards while retaining the old unavailable-rate display.
export function reportRateAmount(quantity, rate) {
 try {
  const cents=approvedWorkAccrualCents(quantity,rate);
  return (cents/100n).toString()+'.'+String(cents%100n).padStart(2,'0')+' грн';
 } catch { return (Number(quantity)*Number(rate)).toFixed(2)+' грн'; }
}
function amountFromCents(cents) {
 const value = Number(cents);
 if (!Number.isSafeInteger(value)) throw new Error('Invalid monetary range');
 return value / 100;
}
export function estimateLine(row){
 const quantity=number(row.quantity), workerRate=number(row.worker_rate), clientRate=number(row.client_rate);
 const laborCents=costingCents(quantity,workerRate), revenueCents=costingCents(quantity,clientRate);
 return {...row,quantity,laborCost:amountFromCents(laborCents),revenue:amountFromCents(revenueCents),
  margin:amountFromCents(revenueCents-laborCents)};
}
export function materialLine(row){
 const cost=costingCents(row.quantity,row.purchase_price),revenue=costingCents(row.quantity,row.customer_price);
 return {cost:amountFromCents(cost),revenue:amountFromCents(revenue),margin:amountFromCents(revenue-cost)};
}
export function planFact(planned,actual){
 const plan=number(planned),fact=number(actual);
 return {plan,fact,remaining:Math.max(0,plan-fact),overrun:Math.max(0,fact-plan),percent:plan?fact/plan*100:null};
}
export function summarizeApproved(rows,approvedStatuses){
 if(!Array.isArray(approvedStatuses)||!approvedStatuses.length) throw new Error("Explicit approved statuses required");
 let laborCost=0n,revenue=0n;
 for(const row of rows){
  if(!approvedStatuses.includes(row.status))continue;
  laborCost+=costingCents(row.quantity,row.worker_rate);
  revenue+=costingCents(row.quantity,row.client_rate);
 }
 return {laborCost:amountFromCents(laborCost),revenue:amountFromCents(revenue),
  laborMargin:amountFromCents(revenue-laborCost)};
}
export function plasterConsumption(area,thicknessMm,kgPerMmM2,bagKg,wastePercent=0){
 const bag=number(bagKg); if(!bag)throw new Error("Bag weight must be positive");
 const kg=number(area)*number(thicknessMm)*number(kgPerMmM2)*(1+number(wastePercent)/100);
 return {kg,bags:Math.ceil(kg/bag)};
}

export function summarizeProjectFinance(approvedWork, expenseTotal, payoutRecords) {
 const safeMoney=value=>{try{return money(value);}catch{return null;}};
 const approved=approvedWork?.filter(row=>row.status==="owner_approved");
 function totalRate(rateKey) {
  if(!approved)return null;
  try {
   return amountFromCents(approved.reduce((total,row)=>total+costingCents(row.quantity,row[rateKey]),0n));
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

 // Exact currency-aware estimate calculation, without changing legacy UAH callers.
export function estimateMoneyLine(row,settings={}){
 const {currency:base}=companySettings(settings);
 const currency=row.currency??'UAH';
 const quantity=decimalRatio(row.quantity);
 const cost=scaleRate(row.worker_rate,currency,quantity);
 const revenue=scaleRate(row.client_rate,currency,quantity);
 return {currency,laborCost:cost,revenue,margin:{currency,minor:revenue.minor-cost.minor},baseCurrency:base};
}
function decimalRatio(value){
 const s=String(value);
 if(!/^\d+(?:\.\d+)?$/.test(s))throw Error('Invalid quantity');
 const [w,f='']=s.split('.');
 return [BigInt(w+f),10n**BigInt(f.length)];
}
function scaleRate(rate,currency,[n,d]){
 const p=parseMoney(String(rate),currency);
 if(p.minor<0n)throw Error('Negative rate');
 return {currency,minor:(2n*p.minor*n+d)/(2n*d)};
}
export function summarizeCurrencyEstimates(rows,statuses,settings={}){
 if(!Array.isArray(statuses)||!statuses.length)throw Error('Explicit approved statuses required');
 const base=companySettings(settings).currency;
 const lines=rows.filter(r=>statuses.includes(r.status)).map(r=>({row:r,line:estimateMoneyLine(r,settings)}));
 const total=key=>reportingTotal(lines.map(({row,line})=>({...line[key],rate:row.rate,rateDate:row.rateDate,rateSource:row.rateSource})),base);
 const revenue=total('revenue'),laborCost=total('laborCost');
 return {revenue,laborCost,margin:{currency:base,minor:revenue.minor-laborCost.minor}};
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

export function summarizeCashFlow(openingCents, dailyRows, period) {
 if (!Number.isSafeInteger(openingCents) || !['day', 'month', 'year'].includes(period)) {
  throw new RangeError('Invalid forecast opening balance or period.');
 }
 const length = { day: 10, month: 7, year: 4 }[period];
 const groups = new Map();
 let previousBalance = BigInt(openingCents);
 for (const row of dailyRows) {
  const date = row.date.slice(0, length);
  const summary = groups.get(date) ?? {
   date, inflow: 0n, outflow: 0n, balance: previousBalance, minimumClosing: row.balance,
  };
  summary.inflow += row.inflow;
  summary.outflow += row.outflow;
  summary.balance = row.balance;
  if (row.balance < summary.minimumClosing) summary.minimumClosing = row.balance;
  groups.set(date, summary);
  previousBalance = row.balance;
 }
 return [...groups.values()];
}
