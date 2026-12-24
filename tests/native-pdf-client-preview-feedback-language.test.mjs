import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mountAppLanguage} from '../modules/app-language.js';

const app=readFileSync(new URL('../app.html', import.meta.url),'utf8');
function fragment(start, end) {
  const from=app.indexOf(start), to=app.indexOf(end,from);
  assert.ok(from>=0 && to>from);
  return app.slice(from,to);
}
function fixture() {
  const nodes=[];
  const node=(value='')=>{
    const attrs=new Map();
    const result={value,textContent:'',setAttribute:(k,v)=>attrs.set(k,v),
      getAttribute:k=>attrs.get(k)??null,removeAttribute:k=>attrs.delete(k)};
    nodes.push(result);return result;
  };
  const document={documentElement:{},addEventListener(){},
    querySelectorAll:s=>s.startsWith('[data-')?nodes.filter(n=>n.getAttribute(s.slice(1,-1))!==null):[]};
  return {node,document,i18n:mountAppLanguage({document,storage:null})};
}

test('missing native drawing selection repaints in UA/RU/EN without opening a PDF', async()=>{
  const {node,i18n}=fixture(), pdfButton=node(), statusNode=node(), page=node('7');
  let file=null, opens=0;
  const $=id=>({openPdfNative:pdfButton,status:statusNode,page})[id];
  const openPdfPreview=async(selected,number,current)=>{
    assert.equal(selected,file);assert.equal(number,'7');assert.equal(current(),true);opens++;
  };
  const status=message=>i18n.setPlainText(statusNode,message);
  new Function('i18n','$','status','getSelectedPdf','openPdfPreview','authEpoch','nativePdfSelection',
    fragment('$("openPdfNative").onclick=','let approvalListRequest=')
  )(i18n,$,status,()=>file,openPdfPreview,1,1);
  i18n.setLanguage('en');
  await pdfButton.onclick();
  assert.equal(statusNode.textContent,'Choose a PDF file');
  i18n.setLanguage('ru');
  assert.equal(statusNode.textContent,'Выберите PDF');
  i18n.setLanguage('uk');
  assert.equal(statusNode.textContent,'Оберіть PDF');
  assert.equal(opens,0);
  file={name:'Документ QA.pdf'};await pdfButton.onclick();
  assert.equal(opens,1);assert.equal(file.name,'Документ QA.pdf');assert.equal(page.value,'7');
});

test('customer preview control feedback repaints while keeping selected project, dates and report unchanged', async()=>{
  const {node,document,i18n}=fixture();
  const fields={photoProject:node(''),clientWeek:node('2026-11-23'),clientEnd:node('')};
  const clientStatus=node(),clientBuild=node(),clientPrint=node(),clientCsv=node(),clientXlsx=node();
  const profile={role:'worker',active:true},projects=[{id:'project',name:'Об’єкт QA'}];
  const calls=[],builds=[],contexts=[],popups=[];
  const period={start:'2026-11-23',end:'2026-11-29'};
  const report={project:'Об’єкт QA',period,groups:[],knownTotal:0,foreignPayments:[]};
  const e=id=>fields[id],clientIsOwner=()=>profile.active&&profile.role==='owner';
  const sb={rpc:async(name,args,options)=>{calls.push([name,args,options]);return {data:null};}};
  const window={open:(...args)=>{popups.push(args);return null;}};
  const buildSource=fragment('clientBuild.onclick=async()=>{','clientSnapshot.onclick=async()=>{');
  const printSource=fragment('const pendingClientPrints=new Set();','return ()=>{');
  const handler=new Function('deps',`
    const {e,clientBuild,clientStatus,clientPrint,clientCsv,clientXlsx,profile,projects,clientIsOwner,
      i18n,document,sb,window,period,report,builds,contexts}=deps;
    let clientVersion=0,clientPhotoVersion=0,clientReport=null;
    const selectedClientReceipts=[];
    const clearClientReport=()=>{clientVersion++; clientReport=null; i18n.setPlainText(clientStatus,'');};
    const reportPeriod=()=>period, readClientCharges=async()=>null,readOwnerWorkReportRates=async()=>[];
    const readProjectRows=async()=>[],clientFinancialBalanceRows=()=>[];
    const buildClientReport=(...values)=>{builds.push(values);return report;};
    const renderClientPreview=()=>{},clientHasRows=()=>false;
    const clientReceiptSelection={setContext(value){contexts.push(value);}};
    const showClientCharges=()=>{throw Error('Unexpected available charges');};
    `+buildSource+printSource+`return {report:()=>clientReport};`
  )({e,clientBuild,clientStatus,clientPrint,clientCsv,clientXlsx,profile,projects,clientIsOwner,i18n,document,sb,window,period,report,builds,contexts});
  i18n.setLanguage('en');
  await clientBuild.onclick();
  assert.equal(clientStatus.textContent,'Only the director can generate the customer report.');
  i18n.setLanguage('ru');
  assert.equal(clientStatus.textContent,'Отчёт заказчику может формировать директор.');
  profile.role='owner';
  await clientBuild.onclick();
  assert.equal(clientStatus.textContent,'Выберите объект.');
  i18n.setLanguage('uk');
  assert.equal(clientStatus.textContent,'Оберіть об’єкт.');
  assert.deepEqual(calls,[]);
  fields.photoProject.value='project';
  await clientBuild.onclick();
  assert.equal(clientStatus.textContent,'Сховище додаткових позицій недоступне.');
  i18n.setLanguage('en');
  assert.equal(clientStatus.textContent,'Storage for additional charges is unavailable.');
  i18n.setLanguage('ru');
  assert.equal(clientStatus.textContent,'Хранилище дополнительных позиций недоступно.');
  assert.equal(handler.report(),report);
  assert.deepEqual(builds,[['Об’єкт QA',period,[],[],[]]]);
  assert.deepEqual(contexts,[{projectId:'project',start:period.start}]);
  assert.deepEqual(calls,[['sbuild_client_operation_cutover',{project:'project'},{get:true}]]);
  await clientPrint.onclick();
  assert.equal(clientStatus.textContent,'Разрешите открыть окно предварительного просмотра.');
  i18n.setLanguage('en');
  assert.equal(clientStatus.textContent,'Allow the preview window to open.');
  i18n.setLanguage('uk');
  assert.equal(clientStatus.textContent,'Дозвольте відкрити вікно попереднього перегляду.');
  assert.deepEqual(popups,[['','_blank']]);
  assert.equal(handler.report(),report);assert.equal(report.knownTotal,0);
  assert.equal(fields.photoProject.value,'project');assert.equal(fields.clientWeek.value,'2026-11-23');
  assert.equal(calls.length,1);assert.equal(builds.length,1);
});
