const currency=new Set(['USD','EUR','PLN']);
const decimal=(value)=>{
 if(typeof value!=='string'||!/^[1-9]\d{0,15}$/.test(value))return null;
 const integer=BigInt(value);
 if(integer>9007199254740991n)return null;
 return (integer/100n).toString()+'.'+String(integer%100n).padStart(2,'0');
};

export function normalizeForeignReportPayments(rows) {
 if(!Array.isArray(rows))throw Error('Недійсні відомості про валютні надходження.');
 return rows.map(row=>{
  const original=decimal(row?.original_minor),booked=decimal(row?.booked_uah_cents);
  if(!original||!booked||!currency.has(row?.currency)||typeof row?.paid_on!=='string'||
     !/^\d{4}-\d{2}-\d{2}$/.test(row.paid_on))throw Error('Недійсні відомості про валютні надходження.');
  return {date:row.paid_on,original:original+' '+row.currency,booked:booked+' UAH'};
 });
}
