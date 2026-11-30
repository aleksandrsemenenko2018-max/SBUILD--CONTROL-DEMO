// Exact monetary primitives; amounts are integer minor units.
export function currencyDigits(code) {
 if(typeof code !== 'string' || !/^[A-Z]{3}$/.test(code)) throw Error('Invalid currency code');
 if(typeof Intl.supportedValuesOf === 'function' && !Intl.supportedValuesOf('currency').includes(code)) throw Error('Unsupported currency');
 return new Intl.NumberFormat('en',{style:'currency',currency:code}).resolvedOptions().maximumFractionDigits;
}
export function parseMoney(value, currency) {
 const digits=currencyDigits(currency);
 if(typeof value !== 'string' || !/^-?\d+(?:[.,]\d+)?$/.test(value.trim())) throw Error('Invalid amount');
 const s=value.trim(), negative=s.startsWith('-');
 const [whole,fraction='']=s.replace(/^-/, '').split(/[.,]/);
 if(fraction.length>digits) throw Error('Excess precision');
 const minor=BigInt(whole)*10n**BigInt(digits)+BigInt(fraction.padEnd(digits,'0')||'0');
 return {currency,minor:negative?-minor:minor};
}
export function addMoney(a,b) {
 if(a.currency!==b.currency) throw Error('Currency mismatch');
 currencyDigits(a.currency);
 if(typeof a.minor!=='bigint'||typeof b.minor!=='bigint') throw Error('Invalid minor units');
 return {currency:a.currency,minor:a.minor+b.minor};
}
export function convertMoney(amount,target,rate) {
 const from=currencyDigits(amount.currency),to=currencyDigits(target);
 if(typeof amount.minor!=='bigint'||typeof rate!=='string'||!/^\d+(?:\.\d+)?$/.test(rate)) throw Error('Invalid conversion');
 const [whole,fraction='']=rate.split('.');
 const numerator=BigInt(whole+fraction);
 if(numerator<=0n) throw Error('Invalid rate');
 const denominator=10n**BigInt(fraction.length+from);
 const n=(amount.minor<0n?-amount.minor:amount.minor)*numerator*10n**BigInt(to);
 const rounded=(2n*n+denominator)/(2n*denominator);
 return {currency:target,minor:amount.minor<0n?-rounded:rounded};
}
