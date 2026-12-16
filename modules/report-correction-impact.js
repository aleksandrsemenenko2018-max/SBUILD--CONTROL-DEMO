const ymd=/^\d{4}-\d{2}-\d{2}$/;
export function explainQuantityImpact(result) {
  if(!result||!ymd.test(result.report_week)||typeof result.same_week_snapshot!=='boolean'||
     typeof result.same_week_payout!=='boolean'||(result.publication_start===null)!==(result.publication_end===null))return null;
  if(result.publication_start!==null&&(!ymd.test(result.publication_start)||!ymd.test(result.publication_end)||
     result.publication_start>result.publication_end))return null;
  return [
    result.publication_start===null ? 'Точного зв’язку з новою клієнтською публікацією не знайдено.' :
      'Початковий звіт є частиною клієнтської публікації: '+result.publication_start+' – '+result.publication_end+'.',
    result.same_week_snapshot ? 'Є клієнтський знімок за тиждень '+result.report_week+'. Склад рядків треба перевірити окремо.' :
      'Клієнтського знімка саме за тиждень '+result.report_week+' не знайдено.',
    result.same_week_payout ? 'За цей тиждень є проведена виплата працівнику. Цей факт не підтверджує, що цей звіт увійшов до суми.' :
      'Проведеної тижневої виплати за цей період не знайдено; інші розрахунки не перевірялися.',
    'Поправка не змінює опублікований звіт, рахунок або виплату автоматично.'
  ];
}
