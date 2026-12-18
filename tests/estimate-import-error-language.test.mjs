import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readEstimateCsv, readEstimateWorksheet } from '../modules/estimate-csv-import.js';
import { localizedUi, mountAppLanguage } from '../modules/app-language.js';

test('spreadsheet header and all-unusable-row errors follow the selected language without changing parser results', () => {
  const source=readFileSync(new URL('../modules/pdf-estimate-ui.js',import.meta.url),'utf8');
  const block=source.match(/^const importReadErrorKeys.*?^function showEstimateImportError\(error\) \{.*?^\}/ms)?.[0];
  const rowCheck=source.match(/^    if \(!imported\.rows\.length\) throw .*$/m)?.[0];
  assert.ok(block && rowCheck);
  const attrs=new Map([['role','status']]);
  const status={childElementCount:0,textContent:'',getAttribute:k=>attrs.get(k),
    setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
  const doc={documentElement:{},addEventListener(){},removeEventListener(){},
    querySelectorAll(sel){return attrs.has(sel.slice(1,-1))?[status]:[];}};
  const i18n=mountAppLanguage({document:doc,storage:null});
  const renderError=new Function('status','statusUi',block+'\nreturn showEstimateImportError;')(
    status,()=>localizedUi(doc,'estimateAnalysis'));
  const badQuantity=readEstimateWorksheet([{position:1,cells:['Назва','Одиниця','Обсяг']},
    {position:7,cells:['Фарбування','м²','']}]);
  assert.deepEqual(badQuantity,{rows:[],issues:[7]});
  const handleRows=new Function('imported','readError',rowCheck);
  const cases=[
    [()=>readEstimateCsv('Назва;Кількість\nРобота;3'),[
      'У CSV потрібні окремі стовпці назви, одиниці та обсягу.',
      'В CSV нужны отдельные столбцы названия, единицы измерения и объёма.',
      'The CSV needs separate columns for the item name, unit, and quantity.',
    ]],
    [()=>readEstimateWorksheet([{position:1,cells:['Позиція','Кількість']}]),[
      'У першому заповненому рядку XLSX потрібні стовпці назви, одиниці та обсягу.',
      'В первой заполненной строке XLSX нужны заголовки названия, единицы измерения и объёма.',
      'The first nonempty row of the XLSX needs headers for the item name, unit, and quantity.',
    ]],
    [()=>handleRows(badQuantity,key=>Object.assign(new Error(key),{estimateAnalysisKey:key})),[
      'У файлі немає придатних позицій.',
      'В файле нет подходящих строк.',
      'No usable estimate rows were found in the file.',
    ]],
  ];
  for(const [read,messages] of cases){
    let error;
    try{read();}catch(failure){error=failure;}
    assert.ok(error instanceof Error);
    if(read!==cases.at(-1)[0])assert.equal(error.message,messages[0]);
    i18n.setLanguage('uk');
    renderError(error);
    for(const [index,locale] of ['uk','ru','en'].entries()){
      i18n.setLanguage(locale);
      assert.equal(status.textContent,messages[index]);
      assert.equal(attrs.get('role'),'status');
    }
  }
  renderError(Object.assign(new Error('Unexpected diagnostic'),{estimateAnalysisKey:'pdfFormat'}));
  i18n.setLanguage('ru');
  assert.equal(status.textContent,'Unexpected diagnostic');
  i18n.destroy();
});
