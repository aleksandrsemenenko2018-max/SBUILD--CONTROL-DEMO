import {currencyDigits} from './multicurrency.js';
export const defaultCompanySettings=Object.freeze({country:'UA',locale:'uk-UA',timeZone:'Europe/Kyiv',currency:'UAH'});
export function companySettings(input={}){
 const s={...defaultCompanySettings,...input};
 if(typeof s.country!=='string'||!/^[A-Z]{2}$/.test(s.country)) throw Error('Invalid country code');
 currencyDigits(s.currency);
 if(typeof s.locale!=='string'||typeof s.timeZone!=='string') throw Error('Invalid locale or timezone');
 s.locale=Intl.getCanonicalLocales(s.locale)[0];
 if(!s.locale) throw Error('Missing locale');
 new Intl.DateTimeFormat(s.locale,{timeZone:s.timeZone});
 return Object.freeze(s);
}
export function businessDate(instant,settings){
 const s=companySettings(settings);
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:s.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(instant));
 const get=t=>parts.find(p=>p.type===t).value;
 return get('year')+'-'+get('month')+'-'+get('day');
}
