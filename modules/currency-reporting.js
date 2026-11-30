import {currencyDigits,addMoney,convertMoney} from './multicurrency.js';
// Preserve original balances; reporting conversion requires an explicit historical rate.
export function currencyBalances(entries) {
 const balances=new Map();
 for(const entry of entries){
  currencyDigits(entry.currency);
  if(typeof entry.minor!=='bigint') throw Error('Invalid minor units');
  balances.set(entry.currency,addMoney(balances.get(entry.currency)||{currency:entry.currency,minor:0n},entry));
 }
 return [...balances.values()];
}
export function reportingTotal(entries,baseCurrency){
 currencyDigits(baseCurrency);
 let total={currency:baseCurrency,minor:0n};
 for(const entry of entries){
  if(entry.currency!==baseCurrency && (!entry.rateDate || !entry.rateSource)) throw Error('Missing FX provenance');
  total=addMoney(total,entry.currency===baseCurrency?entry:convertMoney(entry,baseCurrency,entry.rate));
 }
 return total;
}
